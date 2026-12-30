"""
Venue resolution: find the canonical venue for a scraped event, or create one.

Matching order (AUDIT D10):
  1. same normalized name (unidecode, lowercase, articles/punctuation/"paris" stripped),
     or same former name (venues.normalized_name), the closest one when several venues
     share it (_closest); or same distinctive words (utils.matching.venue_key:
     "38 RIV - Jazz Club & Bar" ~ "38Riv") with no conflicting postcode
  2. same normalized address in the same postcode AND a compatible name
     (several distinct halls share one address, e.g. 211 av. Jean-Jaurès)
  3. < 100 m from the event's coordinates AND trigram name similarity ≥ 0.4
Never when the names or the addresses tell two places apart (utils.matching.distinct_places).
Existing venues are only ENRICHED (COALESCE on empty fields) — never renamed.
The canonical id (canonical_venue_id when set) is returned.
"""

from __future__ import annotations

from typing import Dict, Optional, Tuple

from utils.event import stable_id
from utils.matching import (
    VENUE_GENERIC_KEYS,
    _fold,
    distinct_places,
    haversine_m,
    normalize_address,
    normalize_venue_name,
    trigram_similarity,
    venue_key,
)
from utils.normalize import arrondissement_from_zip, generate_slug, in_idf, normalize_zip

NAME_SIM_NEAR = 0.4
NAME_SIM_SAME_ADDRESS = 0.3
NEAR_METERS = 100
FAR_CELLS = 15  # position inconnue : ni mieux ni pire qu'à 1,5 km


def _guarded(cur, sql: str, params: dict, fetch: bool = False):
    """Run one venue write in its own savepoint: a failure never aborts the caller's
    transaction (the event loop itself takes no per-event savepoint, to save round trips)."""
    cur.execute("SAVEPOINT venue")
    try:
        cur.execute(sql, params)
        row = cur.fetchone() if fetch else None
    except Exception:
        cur.execute("ROLLBACK TO SAVEPOINT venue")
        raise
    cur.execute("RELEASE SAVEPOINT venue")
    return row


CORRECTED_SQL = """
SELECT venue_id::text, source_value ->> 'address' FROM catalog_corrections
WHERE venue_id IS NOT NULL AND lifted_at IS NULL AND source_value ->> 'address' <> ''
"""


def corrected_addresses(cur) -> Dict[str, str]:
    """Lieux dont l'adresse a été corrigée à la main → l'adresse que leurs sources écrivent encore."""
    cur.execute("SAVEPOINT venue")
    try:
        cur.execute(CORRECTED_SQL)
        out = {r[0]: r[1] for r in cur.fetchall() or [] if len(r) == 2}
    except Exception as e:
        cur.execute("ROLLBACK TO SAVEPOINT venue")
        print(f"  [venues] corrections illisibles : {e}")
        return {}
    cur.execute("RELEASE SAVEPOINT venue")
    return out


def _elsewhere(here: dict, venue: dict) -> bool:
    """La source parle d'un autre lieu. L'adresse d'avant correction compte aussi comme la sienne."""
    if not distinct_places(here, venue):
        return False
    before = venue.get("address_before")
    return not before or distinct_places(here, {**venue, "address": before})


class VenueResolver:
    """Resolves venues against an in-memory index loaded once (one query), so a source
    with thousands of events does not pay several round trips per event."""

    def __init__(self, cur=None) -> None:
        self._cache: Dict[str, Tuple[str, bool]] = {}
        self._rows: Dict[str, dict] = {}
        self._by_nn: Dict[str, list] = {}  # its own name
        self._by_label: Dict[str, list] = {}  # venues.normalized_name when it is not its own name
        self._by_key: Dict[str, list] = {}
        self._by_zip: Dict[str, list] = {}
        self._grid: Dict[Tuple[int, int], list] = {}
        self._unsaved: list = []
        if cur is not None:
            self._load(cur)

    # ── index ──
    def _load(self, cur) -> None:
        cur.execute(
            """
            SELECT id, canonical_venue_id, lat, lng, name, normalized_name, address, zip_code,
                   website, arrondissement
            FROM venues
            ORDER BY canonical_venue_id NULLS FIRST, (lat IS NULL), created_at, id
            """
        )
        rows = cur.fetchall() or []
        before = corrected_addresses(cur)
        for row in rows:
            if len(row) < 10:
                continue
            vid, cvid, lat, lng, name, nn, address, zip_code, website, arr = row
            self._add({"id": vid, "canonical_venue_id": cvid, "lat": lat, "lng": lng, "name": name,
                       "normalized_name": nn or normalize_venue_name(name), "address": address,
                       "zip_code": zip_code, "website": website, "arrondissement": arr,
                       **({"address_before": before[str(vid)]} if str(vid) in before else {})})

    @staticmethod
    def _cell(lat, lng) -> Tuple[int, int]:
        return int(float(lat) * 1000), int(float(lng) * 1000)

    def _add(self, v: dict) -> None:
        self._rows[v["id"]] = v
        own = normalize_venue_name(v.get("name"))
        if own:
            self._by_nn.setdefault(own, []).append(v["id"])  # first = preferred (ORDER BY)
        if v["normalized_name"] and v["normalized_name"] != own:
            self._by_label.setdefault(v["normalized_name"], []).append(v["id"])
        key = venue_key(v.get("name"))
        if len(key) >= 4 and key not in VENUE_GENERIC_KEYS:
            self._by_key.setdefault(key, []).append(v["id"])
        if v.get("zip_code"):
            self._by_zip.setdefault(v["zip_code"], []).append(v["id"])
        if v.get("lat") is not None and v.get("lng") is not None:
            self._grid.setdefault(self._cell(v["lat"], v["lng"]), []).append(v["id"])

    def forget_unsaved(self) -> None:
        """The savepoint that created these venues was rolled back."""
        for vid in self._unsaved:
            v = self._rows.pop(vid, None)
            if v:
                for ids in (self._by_nn.get(normalize_venue_name(v.get("name"))), self._by_key.get(venue_key(v.get("name")))):
                    if ids and vid in ids:
                        ids.remove(vid)
        self._unsaved = []
        self._cache.clear()

    def saved(self) -> None:
        self._unsaved = []

    def resolve(self, cur, event: dict) -> Tuple[Optional[str], bool]:
        """Return (canonical venue id, is_geocoded)."""
        name = (event.get("venue_name") or "").strip()
        if not name:
            return None, False
        nn = normalize_venue_name(name)
        cache_key = f"{name.lower()}|{event.get('venue_zip') or ''}|{normalize_address(event.get('venue_address'))}"
        if cache_key in self._cache:
            return self._cache[cache_key]

        lat, lng = event.get("venue_lat"), event.get("venue_lng")
        if lat is not None and lng is not None and not in_idf(lat, lng):
            lat = lng = None  # never store coordinates outside Île-de-France on a venue

        vid = self._match(event, nn, lat, lng)
        if vid:
            v = self._rows[vid]
            self._enrich(cur, vid, event, nn, lat, lng)
            result = (v["canonical_venue_id"] or vid, v["lat"] is not None or lat is not None)
        else:
            new_id = self._create(cur, event, name, nn, lat, lng)
            self._add({"id": new_id, "canonical_venue_id": None, "lat": lat, "lng": lng, "name": name,
                       "normalized_name": nn, "address": event.get("venue_address"),
                       "zip_code": event.get("venue_zip"), "website": event.get("venue_website"),
                       "arrondissement": arrondissement_from_zip(event.get("venue_zip"))})
            self._unsaved.append(new_id)
            result = (new_id, lat is not None)
        self._cache[cache_key] = result
        return result

    # ── matching (in memory) ──
    def _closest(self, ids: list, here: dict, nn: str, zip_code, lat, lng) -> Optional[str]:
        """Parmi des lieux de même nom : le même code postal, puis le vrai nom avant un ancien nom
        (la Grande Halle porte encore « zenith villette »), le nom complet, l'adresse, le plus près."""
        full, addr = _fold(here["name"]), normalize_address(here["address"])

        def fit(vid) -> tuple:
            v = self._rows[vid]
            vz = normalize_zip(v.get("zip_code"))
            known = lat is not None and lng is not None and v.get("lat") is not None
            return (
                0 if zip_code and vz and zip_code != vz else 1,
                bool(zip_code and vz == zip_code),
                normalize_venue_name(v.get("name")) == nn,
                _fold(v.get("name")) == full,
                bool(addr and normalize_address(v.get("address")) == addr),
                -round(haversine_m(lat, lng, v["lat"], v["lng"]) / NEAR_METERS) if known else -FAR_CELLS,
            )

        return max(ids, key=fit) if ids else None  # à égalité, le premier : l'ordre de lecture est fixe

    @staticmethod
    def _name_sim(nn: str, v: dict, contained: bool = True) -> tuple:
        """(ressemblance au vrai nom si elle suffit, meilleure ressemblance) : l'ancien nom ne sert qu'à défaut."""
        def sim(name: str) -> float:
            inside = contained and bool(nn and name) and (nn in name or name in nn)
            return max(trigram_similarity(nn, name), 1.0 if nn == name else 0.9 if inside else 0.0)

        own, label = sim(normalize_venue_name(v.get("name"))), sim(v.get("normalized_name") or "")
        least = NAME_SIM_SAME_ADDRESS if contained else NAME_SIM_NEAR
        return (own if own >= least else 0.0, max(own, label))

    def _match(self, event, nn, lat, lng) -> Optional[str]:
        here = {"name": event.get("venue_name"), "address": event.get("venue_address")}

        def other_place(cand) -> bool:
            v = self._rows.get(cand)
            return bool(v) and _elsewhere(here, v)

        zip_code = normalize_zip(event.get("venue_zip"))
        same_name = self._by_nn.get(nn, []) + self._by_label.get(nn, [])
        vid = self._closest([i for i in same_name if not other_place(i)], here, nn, zip_code, lat, lng)
        if vid:
            return vid

        # same distinctive words ("38 RIV - Jazz Club & Bar" ~ "38Riv"), postcode not contradicting
        for cand in self._by_key.get(venue_key(event.get("venue_name")), []):
            v = self._rows.get(cand)
            if v and _elsewhere(here, v):
                continue
            vz = normalize_zip(v.get("zip_code")) if v else None
            if v and not (zip_code and vz and zip_code != vz):
                if lat is None or v.get("lat") is None or haversine_m(lat, lng, v["lat"], v["lng"]) < 1500:
                    return cand

        addr = event.get("venue_address")
        zip_code = event.get("venue_zip")
        if addr and zip_code:
            na = normalize_address(addr)
            if na:
                best = None
                for cand in self._by_zip.get(zip_code, []):
                    v = self._rows.get(cand)
                    if not v or normalize_address(v["address"]) != na:
                        continue
                    if _elsewhere(here, v):
                        continue
                    sim = self._name_sim(nn, v)
                    if sim[1] >= NAME_SIM_SAME_ADDRESS and (best is None or sim > best[0]):
                        best = (sim, cand)
                if best:
                    return best[1]

        if lat is not None and lng is not None:
            cx, cy = self._cell(lat, lng)
            best = None
            for dx in (-1, 0, 1):
                for dy in (-2, -1, 0, 1, 2):
                    for cand in self._grid.get((cx + dx, cy + dy), []):
                        v = self._rows.get(cand)
                        if not v or haversine_m(lat, lng, v["lat"], v["lng"]) > NEAR_METERS or _elsewhere(here, v):
                            continue
                        sim = self._name_sim(nn, v, contained=False)
                        if sim[1] >= NAME_SIM_NEAR and (best is None or sim > best[0]):
                            best = (sim, cand)
            if best:
                return best[1]
        return None

    # ── writes ──
    def _enrich(self, cur, venue_id, event, nn, lat, lng) -> None:
        zip_code = event.get("venue_zip")
        v = self._rows.get(venue_id)
        if v is not None:
            fills = {
                "address": (not v.get("address")) and event.get("venue_address"),
                "zip_code": (not v.get("zip_code")) and zip_code,
                "website": (not v.get("website")) and event.get("venue_website"),
                "geo": v.get("lat") is None and lat is not None,
            }
            if not any(fills.values()):
                return  # nothing to fill: no round trip
            if fills["address"]:
                v["address"] = event.get("venue_address")
            if fills["zip_code"]:
                v["zip_code"] = zip_code
            if fills["website"]:
                v["website"] = event.get("venue_website")
            if fills["geo"]:
                v["lat"], v["lng"] = lat, lng
        _guarded(cur, """
            UPDATE venues SET
                normalized_name = COALESCE(normalized_name, %(nn)s),
                address = COALESCE(NULLIF(address, ''), %(address)s),
                zip_code = COALESCE(zip_code, %(zip)s),
                arrondissement = COALESCE(arrondissement, %(arr)s),
                website = COALESCE(website, %(website)s),
                geocode_status = CASE WHEN lat IS NULL AND %(lat)s::float8 IS NOT NULL
                                      THEN 'ok' ELSE geocode_status END,
                lng = CASE WHEN lat IS NULL AND %(lat)s::float8 IS NOT NULL THEN %(lng)s ELSE lng END,
                lat = CASE WHEN lat IS NULL AND %(lat)s::float8 IS NOT NULL THEN %(lat)s ELSE lat END
            WHERE id = %(id)s
            """, {
                "nn": normalize_venue_name(v["name"]) if v else nn,  # le nom du lieu, jamais celui de la sortie
                "address": event.get("venue_address"),
                "zip": zip_code,
                "arr": arrondissement_from_zip(zip_code),
                "website": event.get("venue_website"),
                "lat": lat,
                "lng": lng,
                "id": venue_id,
            })

    def _create(self, cur, event, name, nn, lat, lng) -> str:
        zip_code = event.get("venue_zip")
        base_slug = generate_slug(name)
        params = {
            "name": name,
            "address": event.get("venue_address"),
            "city": event.get("venue_city") or ("Paris" if (zip_code or "").startswith("75") else None),
            "zip": zip_code,
            "arr": arrondissement_from_zip(zip_code),
            "lat": lat,
            "lng": lng,
            "website": event.get("venue_website"),
            "nn": nn,
            "geo_status": "ok" if lat is not None else "pending",
        }
        for slug in (base_slug, f"{base_slug}-{zip_code}" if zip_code else None,
                     f"{base_slug}-{stable_id(name, event.get('venue_address'))[:6]}"):
            if not slug:
                continue
            params["slug"] = slug
            row = _guarded(cur, """
                INSERT INTO venues (name, slug, address, city, zip_code, arrondissement,
                                    lat, lng, website, normalized_name, geocode_status)
                VALUES (%(name)s, %(slug)s, %(address)s, COALESCE(%(city)s, 'Paris'), %(zip)s, %(arr)s,
                        %(lat)s, %(lng)s, %(website)s, %(nn)s, %(geo_status)s)
                ON CONFLICT (slug) DO NOTHING
                RETURNING id
                """, params, fetch=True)
            if row:
                return row[0]
        raise RuntimeError(f"could not create venue '{name}' (slug conflicts)")
