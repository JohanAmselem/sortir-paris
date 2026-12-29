"""Séances, sens du prix et nature retenus pour chaque fiche affichée (CAT-002, CAT-003, CAT-004).

L'import écrit event_facts, ligne par ligne, source par source. Ici, après le dédoublonnage, les
doublons d'une fiche sont comparés et le résultat va dans events, seul lu par le site.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from utils.dates import PARIS
from utils.nature import nature_of

# Une lecture plus ancienne ne vaut plus rien : la salle a pu ajouter ou retirer des dates.
FACTS_MAX_AGE = timedelta(days=5)
LONG_RUN = timedelta(hours=12)
# Théâtre, humour et comédies musicales, expositions : le périmètre validé. Ailleurs, rien ne change.
RUN_CATEGORIES = ("theatre", "spectacles", "expos")
# Un écart plus petit entre deux billetteries, ce sont des frais, pas un tarif qui varie.
PRICE_GAP = 1.25
FIELDS = ("days_known", "sessions", "session_minutes", "nature", "price_from", "price_group", "price_condition", "entry_mode")


def _day(d: datetime):
    return d.astimezone(PARIS).date()


def _all_days(canon: dict, m: dict, now: datetime) -> Optional[List[datetime]]:
    """Les séances à venir d'une source, si elles couvrent bien toute la période de la fiche."""
    if m.get("days_known") != "all" or not m.get("sessions"):
        return None
    length = timedelta(minutes=m.get("session_minutes") or 120)
    ahead = sorted(s for s in m["sessions"] if s + length > now)
    if not ahead:
        return None
    start, end = canon["start_date"], canon.get("end_date") or canon["start_date"]
    if start > now and _day(ahead[0]) > _day(start):
        return None  # une autre source connaît une séance plus tôt : la liste est incomplète
    if end - start > LONG_RUN and _day(ahead[-1] + length) < _day(end) - timedelta(days=1):
        return None  # la billetterie n'a ouvert que les premières semaines
    return ahead


def merge_facts(canon: dict, members: List[dict], now: Optional[datetime] = None) -> dict:
    """`canon` : la fiche affichée ; `members` : ses lignes, elle comprise (faits de event_facts, prix, source)."""
    now = now or datetime.now(timezone.utc)
    own = next((m for m in members if m["id"] == canon["id"]), {})
    fresh = [m for m in members if m.get("read_at") and now - m["read_at"] < FACTS_MAX_AGE]
    out = {"days_known": "unknown", "sessions": None, "session_minutes": None}
    runs = canon.get("category") in RUN_CATEGORIES
    lists = [(m["id"] == canon["id"], len(days), days, m) for m in fresh if runs and (days := _all_days(canon, m, now))]
    if lists:
        _, _, days, m = max(lists, key=lambda x: (x[0], x[1], x[3]["source"]))
        out = {"days_known": "all", "sessions": days, "session_minutes": m.get("session_minutes")}
    elif runs:
        # Une période sans ses jours : au mieux, la prochaine séance.
        ahead = sorted(m["start_date"] for m in fresh if m.get("days_known") in ("next", "all") and m.get("time_known") and m["start_date"] > now)
        if ahead:
            out = {"days_known": "next", "sessions": ahead[:1], "session_minutes": None}

    paid = canon.get("price_status") == "paid" and (canon.get("price_min") or 0) > 0
    top = max([m.get("price_max") or 0 for m in members if m.get("price_status") == "paid"], default=0)
    out["price_from"] = bool(paid and (any(m.get("price_from") for m in fresh) or top > canon["price_min"] * PRICE_GAP))
    out["price_group"] = bool(paid and any(m.get("price_group") for m in fresh))
    for k in ("price_condition", "entry_mode"):
        said = [own.get(k)] if own.get(k) else list(dict.fromkeys(m[k] for m in fresh if m.get(k)))
        out[k] = said[0] if len(said) == 1 else None
    out["nature"] = nature_of(canon["title"], canon.get("category"), start=canon["start_date"], end=canon.get("end_date"),
                              sessions=max((len(m["sessions"]) for m in fresh if m.get("days_known") == "all" and m.get("sessions")), default=0), venue=canon.get("venue"))
    return out


ROWS_SQL = """
SELECT e.id::text AS id, coalesce(e.canonical_event_id, e.id)::text AS card, e.source, e.title, c.slug AS category, v.name AS venue,
       e.start_date, e.end_date, e.time_known, e.price_min, e.price_max, e.price_status,
       f.days_known, f.sessions, f.session_minutes, f.price_from, f.price_group, f.price_condition, f.entry_mode, f.read_at,
       to_jsonb(ARRAY[e.days_known, e.nature, e.price_from::text, e.price_group::text, e.price_condition, e.entry_mode, e.session_minutes::text]) AS shown,
       e.sessions AS shown_sessions
FROM events e
LEFT JOIN event_facts f ON f.event_id = e.id
LEFT JOIN categories c ON c.id = e.category_id
LEFT JOIN venues v ON v.id = e.venue_id
WHERE e.status IN ('active', 'draft')
  AND (coalesce(e.end_date, e.start_date) >= now() - interval '6 hours'
       OR (f.days_known = 'all' AND f.sessions[array_length(f.sessions, 1)] > now()))
  AND c.slug IS DISTINCT FROM 'cinema'
"""

SET_SQL = """
UPDATE events SET days_known = %(days_known)s, sessions = %(sessions)s::timestamptz[], session_minutes = %(session_minutes)s,
    nature = %(nature)s, price_from = %(price_from)s, price_group = %(price_group)s,
    price_condition = %(price_condition)s, entry_mode = %(entry_mode)s
WHERE id = %(id)s
"""

# Un minimum de 0 € sur une fiche payante : « prix inconnu » (les imports d'avant l'écrivaient).
ZERO_MIN_SQL = """
UPDATE events SET price_status = 'unknown', price_min = 0, price_max = 0
WHERE price_status = 'paid' AND price_min = 0 AND status IN ('active', 'draft')
"""


def show_facts(conn, now: Optional[datetime] = None) -> int:
    from pipelines.ingest import _exec_many

    now = now or datetime.now(timezone.utc)
    with conn.cursor() as cur:
        cur.execute(ZERO_MIN_SQL)
        zero = cur.rowcount
        cur.execute(ROWS_SQL)
        cols = [d[0] for d in cur.description]
        rows = [dict(zip(cols, r)) for r in cur.fetchall()]
        groups: Dict[str, List[dict]] = defaultdict(list)
        for r in rows:
            groups[r["card"]].append(r)
        changes, kinds, natures = [], defaultdict(int), defaultdict(int)
        for r in rows:
            if r["card"] != r["id"]:
                continue
            f = merge_facts(r, groups[r["id"]], now)
            kinds[f["days_known"]] += 1
            natures[f["nature"]] += 1
            wanted = [f["days_known"], f["nature"], str(f["price_from"]).lower(), str(f["price_group"]).lower(),
                      f["price_condition"], f["entry_mode"], None if f["session_minutes"] is None else str(f["session_minutes"])]
            if wanted != r["shown"] or (f["sessions"] or None) != (r["shown_sessions"] or None):
                changes.append({**f, "id": r["id"]})
        _exec_many(cur, SET_SQL, changes)
    conn.commit()
    print(f"[facts] {len(changes)} fiches mises à jour ; jours {dict(kinds)} ; natures {dict(natures)} ; {zero} minimums à 0 € retirés")
    return len(changes)
