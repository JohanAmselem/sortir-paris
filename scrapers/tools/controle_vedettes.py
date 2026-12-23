"""
Contrôle quotidien des sorties mises en avant sur l'accueil (ce soir, ce week-end) : 20 fiches au plus.
Lecture seule. Le résultat s'affiche dans le résumé de la collecte GitHub ; aucun mail, et la
collecte reste verte : ce sont des fiches à regarder, pas une panne.

  python -m tools.controle_vedettes
"""

from __future__ import annotations

import os
import re
import sys

import httpx

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tools.backfill_db import connect, fetch_dicts  # noqa: E402
from utils.descriptions import strip_markdown  # noqa: E402
from utils.matching import normalize_venue_name, street_parts, unidecode  # noqa: E402

SITE = "https://www.panameclub.fr"
MAX_EVENTS = 20
# Refuse les robots (403) : on respecte ce refus, la page n'est pas demandée.
NO_FETCH = {"offi"}
UA = {"User-Agent": "PanameClubBot/1.0 (+https://www.panameclub.fr)"}

SQL = """
SELECT e.id::text AS id, e.slug, e.title, e.description, e.source, e.source_url, e.price_status,
       v.name AS venue, v.address, c.slug AS category
FROM events e LEFT JOIN venues v ON v.id = e.venue_id LEFT JOIN categories c ON c.id = e.category_id
WHERE e.id = ANY(%s::uuid[])
"""


def _plain(html: str) -> str:
    text = re.sub(r"(?s)<script(?![^>]*ld\+json).*?</script>|<style.*?</style>", " ", html)
    return " " + re.sub(r"[^a-z0-9]+", " ", unidecode(text).lower()) + " "


def venue_on_page(venue: str, address, html: str) -> bool:
    """La page de la source cite-t-elle la salle, par son nom ou par son adresse ?"""
    page = _plain(html)
    words = [w for w in normalize_venue_name(venue).split() if len(w) >= 4]
    if words and all(f" {w} " in page for w in words):
        return True
    number, street = street_parts(address)
    return bool(number) and f" {number} " in page and any(f" {w} " in page for w in street)


def problems(row: dict, page=None) -> list:
    out = []
    if not row.get("venue"):
        out.append("sans lieu")
    if page is not None:
        if page[0] in (404, 410):
            out.append(f"page de la source disparue ({page[0]})")
        elif page[0] == 200 and row.get("venue") and len(page[1]) > 5000 and not venue_on_page(row["venue"], row.get("address"), page[1]):
            out.append(f"la source ne cite pas « {row['venue']} »")
    desc = row.get("description")
    if desc and strip_markdown(desc) != desc:
        out.append("balises dans le texte")
    if row.get("price_status") == "unknown":
        out.append("prix inconnu")
    return out


def main() -> int:
    ids: list = []
    lines = ["### Sorties mises en avant", "", "| Sortie | À regarder |", "|---|---|"]
    with httpx.Client(timeout=15, follow_redirects=True, headers=UA) as http:
        for when in ("tonight", "weekend"):
            home = http.get(f"{SITE}/api/v2/home", params={"when": when})
            home.raise_for_status()
            body = home.json()
            ids += [e["id"] for e in body.get("picks", []) + (body.get("weekend", []) if when == "weekend" else [])]
        ids = list(dict.fromkeys(ids))[:MAX_EVENTS]
        with connect() as conn:
            rows = fetch_dicts(conn, SQL, (ids,))
        flagged = 0
        for row in rows:
            page = None
            if row.get("source_url") and row["source"] not in NO_FETCH:
                try:
                    r = http.get(row["source_url"])
                    page = (r.status_code, r.text)
                except httpx.HTTPError:
                    page = None  # la source ne répond pas : on ne conclut rien
            found = problems(row, page)
            if found:
                flagged += 1
                title = row["title"].replace("|", "/")
                lines.append(f"| [{title}]({SITE}/evenements/{row['slug']}) | {', '.join(found)} |")
    lines.append("")
    lines.append(f"{len(rows)} fiches contrôlées, {flagged} à regarder.")
    report = "\n".join(lines)
    print(report)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
            f.write(report + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
