"""Paires proches à relire (CAT-005, 29/12/2026) : étape « pairs » de `python cron.py --post`.

Le dédoublonnage réunit seul les cas évidents. Le reste coexiste : ici, les paires les plus proches
sont proposées à la relecture (page interne /admin/controle). Rien n'est réuni par ce module.
"""

from __future__ import annotations

from typing import Iterable, List, Tuple

from pipelines import dedup as d
from pipelines.venue_links import zips_conflict
from utils.matching import haversine_m, venue_tokens

MAX_EVENT_PAIRS = 110
MAX_VENUE_PAIRS = 60
MIN_SIM = 0.5
# Un titre contenu dans l'autre suffit (« Harems » dans « Harems au Théâtre 14 »), sauf s'il ne dit rien.
MIN_CONTAINED = 0.15
VENUE_NEAR_METERS = 40


def _plain_two_sessions(a: dict, b: dict) -> bool:
    """La même source liste deux fois le même titre à deux heures : deux séances, rien à relire."""
    return a.get("source") == b.get("source") and not d.same_slot(a, b)


def event_pairs(rows: List[dict], limit: int = MAX_EVENT_PAIRS) -> List[Tuple[str, str, float]]:
    """Pur : [(a, b, proximité)] des fiches affichées qui se ressemblent, les plus proches d'abord."""
    for r in rows:
        d._prepare(r)
    out = []
    for x, y in d.candidate_pairs(rows):
        a, b = rows[x], rows[y]
        if str(b["id"]) in (a.get("apart") or ()) or _plain_two_sessions(a, b):
            continue
        if not d.dates_match(a, b) or not d.venues_match(a, b):
            continue
        if not a["_tok"] or not b["_tok"]:
            continue
        sim = d._title_sim(a, b)
        contained = d._contains(a["_tok"], b["_tok"]) or d._contains(b["_tok"], a["_tok"])
        if sim < MIN_SIM and not (contained and sim >= MIN_CONTAINED):
            continue
        # Même heure : presque sûrement la même sortie. Même jour, autre heure : à regarder.
        score = sim + 0.4 * contained + 0.4 * d.same_slot(a, b)
        i, j = sorted((str(a["id"]), str(b["id"])))
        out.append((i, j, round(score, 3)))
    out.sort(key=lambda p: (-p[2], p[0], p[1]))
    return out[:limit]


def venue_pairs(venues: Iterable[dict], limit: int = MAX_VENUE_PAIRS) -> List[Tuple[str, str, float]]:
    """Pur : lieux affichés à moins de 40 m l'un de l'autre et qui partagent un mot de leur nom."""
    rows = [dict(v) for v in venues if v.get("lat") is not None and v.get("canonical_venue_id") is None and v.get("upcoming")]
    rows.sort(key=lambda v: float(v["lat"]))
    out = []
    for i, a in enumerate(rows):
        wa = set(venue_tokens(a["name"]))
        for b in rows[i + 1:]:
            if float(b["lat"]) - float(a["lat"]) > 0.0005:
                break
            if str(b["id"]) in (a.get("apart") or ()) or zips_conflict(a, b):
                continue
            far = haversine_m(a["lat"], a["lng"], b["lat"], b["lng"])
            common = wa & set(venue_tokens(b["name"]))
            if far > VENUE_NEAR_METERS or not common:
                continue
            x, y = sorted((str(a["id"]), str(b["id"])))
            share = len(common) / max(1, min(len(wa), len(set(venue_tokens(b["name"])))))
            out.append((x, y, round(share + (1 - far / VENUE_NEAR_METERS) * 0.5, 3)))
    out.sort(key=lambda p: (-p[2], p[0], p[1]))
    return out[:limit]


VENUES_SQL = """
SELECT v.id::text AS id, v.name, v.address, v.zip_code, v.lat, v.lng, v.canonical_venue_id::text AS canonical_venue_id, n.cnt AS upcoming,
       (SELECT array_agg((CASE WHEN p.a = v.id THEN p.b ELSE p.a END)::text) FROM catalog_pairs p
        WHERE p.kind = 'venue' AND p.decision = 'two' AND v.id IN (p.a, p.b)) AS apart
FROM venues v
JOIN (SELECT venue_id, count(*) AS cnt FROM events
      WHERE status = 'active' AND canonical_event_id IS NULL AND coalesce(end_date, start_date) >= now()
      GROUP BY venue_id) n ON n.venue_id = v.id
"""

# Une paire jamais tranchée disparaît quand elle ne se ressemble plus ; une décision ne bouge pas.
CLEAN_SQL = """
DELETE FROM catalog_pairs p WHERE p.kind = %(kind)s AND p.decision IS NULL
  AND NOT EXISTS (SELECT 1 FROM unnest(%(a)s::uuid[], %(b)s::uuid[]) AS n(a, b) WHERE n.a = p.a AND n.b = p.b)
"""
SAVE_SQL = """
INSERT INTO catalog_pairs (kind, a, b, score)
SELECT %(kind)s, a, b, s FROM unnest(%(a)s::uuid[], %(b)s::uuid[], %(s)s::real[]) AS n(a, b, s)
ON CONFLICT (kind, a, b) DO UPDATE SET score = EXCLUDED.score
WHERE catalog_pairs.decision IS NULL AND catalog_pairs.score IS DISTINCT FROM EXCLUDED.score
"""


def propose_pairs(conn) -> int:
    rows_sql = d.ROWS_SQL.replace("WHERE e.status IN ('active', 'draft')", "WHERE e.status = 'active' AND e.category_id IS DISTINCT FROM (SELECT id FROM categories WHERE slug = 'cinema')")
    with conn.cursor() as cur:
        cur.execute(rows_sql)
        cols = [c[0] for c in cur.description]
        found = {"event": event_pairs([dict(zip(cols, r)) for r in cur.fetchall()])}
        cur.execute(VENUES_SQL)
        cols = [c[0] for c in cur.description]
        found["venue"] = venue_pairs([dict(zip(cols, r)) for r in cur.fetchall()])
        for kind, pairs in found.items():
            p = {"kind": kind, "a": [x[0] for x in pairs], "b": [x[1] for x in pairs], "s": [x[2] for x in pairs]}
            cur.execute(CLEAN_SQL, p)
            cur.execute(SAVE_SQL, p)
    conn.commit()
    print(f"[pairs] à relire : {len(found['event'])} paires de fiches, {len(found['venue'])} paires de lieux")
    return sum(len(p) for p in found.values())
