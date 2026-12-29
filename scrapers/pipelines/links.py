"""
Contrôle des sorties mises en avant (CAT-010, 29/12/2026) : `python cron.py --links`, matin et 18 h.

Pour une centaine de fiches (ce soir, ces jours-ci, les grandes dates), relit la page de
billetterie. Une seule page par fiche, une requête toutes les 2 s par site, robots.txt respecté.
Trois réponses possibles :
  - ok      : la page répond et ne contredit pas la fiche → compteur remis à zéro ;
  - absent  : page introuvable (404, 410), ou page d'UNE séance annulée ou à une autre date ;
  - muet    : site en panne, refus, robots.txt, page illisible → on ne conclut rien.
Il faut deux « absent » séparés d'au moins 6 h pour sortir une fiche des sélections : un site
en panne une heure ne retire jamais une bonne fiche. La fiche garde son adresse.
L'état du billet lu au passage (« complet ») est enregistré comme à la collecte.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional
from urllib.robotparser import RobotFileParser
from urllib.parse import urlparse

from utils.dates import normalize_when, paris_local
from utils.http import BudgetExceeded, PoliteClient
from utils.jsonld import extract_jsonld, iter_events
from utils.normalize import ticket_state_from_offers

SITE = "https://www.panameclub.fr"
MAX_LINKS = 100
SPACING_HOURS = 6
GONE = {404, 410}

# D'abord ce que l'accueil montre en ce moment, puis ce soir, demain, le week-end et les grandes dates.
# offi.fr refuse les robots (403) : on respecte ce refus, la page n'est pas demandée.
SELECT_SQL = """
SELECT e.id, e.title, e.start_date, e.end_date, coalesce(e.booking_url, e.source_url) AS url, e.link_failures
FROM events e LEFT JOIN categories c ON c.id = e.category_id
WHERE e.status = 'active' AND e.canonical_event_id IS NULL AND e.image_url IS NOT NULL
  AND coalesce(e.booking_url, e.source_url) ~ '^https?://'
  AND c.slug IS DISTINCT FROM 'cinema'
  AND (e.end_date IS NULL OR e.end_date - e.start_date < interval '12 hours')
  AND e.start_date BETWEEN now() AND now() + interval '180 days'
  AND coalesce(e.booking_url, e.source_url) !~* '^https?://([^/]*[.])?offi[.]fr/'
  AND (e.id = ANY(%(shown)s::uuid[]) OR e.start_date < now() + interval '4 days' OR e.quality_score >= 90 OR e.link_failures > 0)
  AND (e.link_checked_at IS NULL OR e.link_checked_at < now() - make_interval(hours => %(spacing)s))
ORDER BY (e.link_failures > 0) DESC,
         (e.id = ANY(%(shown)s::uuid[])) DESC,
         (e.start_date < now() + interval '30 hours') DESC,
         (e.start_date < now() + interval '4 days') DESC,
         e.quality_score DESC, e.start_date, e.id
LIMIT %(limit)s
"""

SAVE_SQL = """
UPDATE events SET
    link_checked_at = now(),
    link_failures = CASE %(verdict)s WHEN 'ok' THEN 0 WHEN 'absent' THEN LEAST(link_failures + 1, 100) ELSE link_failures END,
    ticket_state = CASE WHEN %(ticket)s <> 'unknown' THEN %(ticket)s ELSE ticket_state END,
    ticket_checked_at = CASE WHEN %(ticket)s <> 'unknown' THEN now() ELSE ticket_checked_at END
WHERE id = %(id)s
"""


def judge(status: Optional[int], html: str, start: datetime) -> tuple:
    """(verdict, état du billet, motif) d'une page de billetterie. Pur."""
    if status in GONE:
        return "absent", "unknown", f"page introuvable ({status})"
    if status != 200:
        return "muet", "unknown", f"réponse {status}"
    sessions = [o for o in iter_events(extract_jsonld(html)) if o.get("startDate")]
    day = paris_local(start.isoformat()).date()
    # Même jour, publié à l'heure de Paris : c'est notre séance.
    same = [o for o in sessions if _day(o) == day]
    if len(same) == 1:
        if "cancel" in str(same[0].get("eventStatus") or "").lower():
            return "absent", "unknown", "séance annulée à la source"
        return "ok", ticket_state_from_offers(same[0].get("offers")), ""
    # Une page qui n'annonce qu'une séance, un autre jour : la nôtre n'y est plus. Une liste ne prouve rien.
    if len(sessions) == 1 and _day(sessions[0]) and not sessions[0].get("endDate") and not sessions[0].get("subEvent"):
        return "absent", "unknown", f"la page annonce le {_day(sessions[0]):%d/%m}"
    return "ok", "unknown", ""


def _day(obj: dict):
    iso, _ = normalize_when(obj.get("startDate"))
    local = paris_local(iso) if iso else None
    return local.date() if local else None


def _allowed(client: PoliteClient, cache: dict, url: str) -> bool:
    p = urlparse(url)
    host = f"{p.scheme}://{p.netloc}"
    if host not in cache:
        rp = None
        try:
            resp = client.get(host + "/robots.txt")
            if resp.status_code == 200:
                rp = RobotFileParser()
                rp.parse(resp.text.splitlines())
        except BudgetExceeded:
            raise
        except Exception:
            rp = None
        cache[host] = rp
    return cache[host] is None or cache[host].can_fetch("PanameClubBot", url)


def shown_ids(client: PoliteClient) -> list:
    """Les fiches de l'accueil et de « Notre choix », lues sur le site public. Une panne n'arrête pas le contrôle."""
    ids: list = []
    for when in ("tonight", "weekend"):
        body = client.get_json(f"{SITE}/api/v2/home?when={when}") or {}
        ids += [e["id"] for block in ("picks", "weekend", "bigDates") for e in body.get(block) or []]
    return list(dict.fromkeys(ids))


def check_links(conn, limit: int = MAX_LINKS, client: Optional[PoliteClient] = None) -> dict:
    own = client is None
    client = client or PoliteClient(delay=2.0, retries=0, timeout=15)
    shown = shown_ids(client)
    with conn.cursor() as cur:
        cur.execute(SELECT_SQL, {"limit": limit, "spacing": SPACING_HOURS, "shown": shown})
        cols = [d[0] for d in cur.description]
        rows = [dict(zip(cols, r)) for r in cur.fetchall()]
    conn.commit()
    counts = {"ok": 0, "absent": 0, "muet": 0}
    robots: dict = {}
    try:
        for r in rows:
            status, html = None, ""
            try:
                if _allowed(client, robots, r["url"]):
                    resp = client.get(r["url"])
                    status, html = resp.status_code, resp.text if resp.status_code == 200 else ""
                verdict, ticket, why = judge(status, html, r["start_date"])
            except BudgetExceeded:
                print("  [links] budget épuisé : le reste au prochain passage")
                break
            except Exception as e:
                verdict, ticket, why = "muet", "unknown", type(e).__name__
            counts[verdict] += 1
            if verdict == "absent":
                print(f"  [links] {r['title'][:60]} : {why} (échec n° {r['link_failures'] + 1})")
            with conn.cursor() as cur:
                cur.execute(SAVE_SQL, {"id": r["id"], "verdict": verdict, "ticket": ticket})
            conn.commit()
    finally:
        if own:
            client.close()
    print(f"[links] {len(rows)} fiches mises en avant : {counts['ok']} bonnes, {counts['absent']} introuvables, "
          f"{counts['muet']} sans réponse exploitable")
    return counts
