"""
Rattrapage de l'affichage des sorties vivantes avec les règles de la collecte (R11) :
- titres : fin d'article « … au Casino de Paris en décembre 2026 » (utils/titles) et les
  autres règles de clean_display_title ;
- descriptions et accroches : licences, producteur, « Achat limité à … » (utils/descriptions) ;
- noms de lieux tout en capitales : « THEATRE DES VARIETES » → « Théâtre des Variétés ».
  Seul venues.name change : slug et normalized_name (rapprochement à la collecte) restent.

Usage (depuis scrapers/) :
  python -m tools.backfill_affichage                    # (défaut) lecture seule : compte et montre
  python -m tools.backfill_affichage --apply            # écrit le fichier de retour, puis la base
  python -m tools.backfill_affichage --rollback FICHIER # remet les valeurs d'origine

--apply écrit D'ABORD affichage_rollback_<date>_<heure>.json (--file pour choisir) avec
l'ancienne et la nouvelle valeur de chaque champ, puis met à jour par lots de 500 ; une
valeur changée entre-temps n'est pas touchée, à l'aller comme au retour.
Ne pas lancer pendant la collecte (Actions « Daily Scraper », 5 h 30 et 15 h 30 UTC).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tools.backfill_db import begin, connect, fetch_dicts  # noqa: E402
from utils.descriptions import clean_description, clean_short_desc  # noqa: E402
from utils.titles import clean_display_title, venue_display_name  # noqa: E402

CHUNK = 500
FIELDS = {("events", "title"), ("events", "description"), ("events", "short_desc"), ("venues", "name")}

EVENTS_SQL = """
SELECT e.id::text AS id, e.source, e.title, e.description, e.short_desc,
       v.name AS venue_name, c.name AS canonical_venue_name
FROM events e
LEFT JOIN venues v ON v.id = e.venue_id
LEFT JOIN venues c ON c.id = v.canonical_venue_id
WHERE e.status IN ('active', 'draft')
  AND coalesce(e.end_date, e.start_date) >= now() - interval '6 hours'
"""
VENUES_SQL = "SELECT id::text AS id, name FROM venues"


def plan(events, venues) -> list:
    """Pure : [{table, field, id, old, new, source}] pour chaque valeur qui change."""
    out = []

    def add(table, field, row, new):
        if new != row.get(field):
            out.append({"table": table, "field": field, "id": row["id"], "old": row.get(field),
                        "new": new, "source": row.get("source") or "venues"})

    for r in events:
        title = clean_display_title(r["title"], source=r["source"],
                                    venue_names=[r.get("venue_name"), r.get("canonical_venue_name")])
        add("events", "title", r, title or r["title"])
        desc = clean_description(r.get("description"))
        add("events", "description", r, desc)
        add("events", "short_desc", r, clean_short_desc(r.get("short_desc"), r.get("description"), desc))
    for v in venues:
        add("venues", "name", v, venue_display_name(v["name"]) or v["name"])
    return out


def report(changes: list, examples: int) -> None:
    counts = Counter((c["table"], c["field"]) for c in changes)
    for (table, field), n in sorted(counts.items()):
        subset = [c for c in changes if (c["table"], c["field"]) == (table, field)]
        print(f"[affichage] {table}.{field} : {n} à nettoyer {dict(Counter(c['source'] for c in subset).most_common(6))}")
        for c in subset[:examples]:
            print(f"    « {(c['old'] or '')[:90]} » → « {(c['new'] or '(vide)')[:90]} »")


def _write(conn, changes: list, frm: str, to: str) -> int:
    """Remplace la valeur `frm` par `to`, seulement si la base a encore `frm`."""
    n = 0
    for table, field in sorted({(c["table"], c["field"]) for c in changes}):
        if (table, field) not in FIELDS:
            raise SystemExit(f"champ inattendu : {table}.{field}")
        subset = [c for c in changes if (c["table"], c["field"]) == (table, field)]
        for i in range(0, len(subset), CHUNK):
            chunk = subset[i:i + CHUNK]
            begin(conn)
            with conn.cursor() as cur:
                stamp = ", updated_at = now()" if table == "events" else ""  # venues n'a pas la colonne
                cur.execute(
                    f"""UPDATE {table} t SET {field} = d.new{stamp}
                        FROM unnest(%s::uuid[], %s::text[], %s::text[]) AS d(id, old, new)
                        WHERE t.id = d.id AND t.{field} IS NOT DISTINCT FROM d.old""",
                    ([c["id"] for c in chunk], [c[frm] for c in chunk], [c[to] for c in chunk]))
                n += cur.rowcount
            conn.commit()
    return n


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = p.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true", help="(défaut) compte et montre, n'écrit rien")
    g.add_argument("--apply", action="store_true", help="écrit le fichier de retour puis la base")
    g.add_argument("--rollback", metavar="FICHIER", help="remet les valeurs d'un fichier de retour")
    p.add_argument("--file", help="fichier de retour de --apply")
    p.add_argument("--examples", type=int, default=8)
    a = p.parse_args(argv)
    if a.rollback:
        with open(a.rollback, encoding="utf-8") as f:
            changes = json.load(f)
        with connect(write=True) as conn:
            print(f"[affichage] {_write(conn, changes, 'new', 'old')} valeurs restaurées sur {len(changes)}")
        return 0
    with connect(write=a.apply) as conn:
        changes = plan(fetch_dicts(conn, EVENTS_SQL), fetch_dicts(conn, VENUES_SQL))
        report(changes, a.examples)
        if a.apply and changes:
            path = a.file or f"affichage_rollback_{datetime.now():%Y%m%d_%H%M%S}.json"
            with open(path, "x", encoding="utf-8") as f:  # "x" : n'écrase jamais un retour
                json.dump(changes, f, ensure_ascii=False)
            print(f"[affichage] fichier de retour : {os.path.abspath(path)}")
            print(f"[affichage] {_write(conn, changes, 'old', 'new')} valeurs réécrites sur {len(changes)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
