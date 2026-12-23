"""
Sépare les lieux fusionnés à tort (« Club Montparnasse » → Gaîté Montparnasse) d'après
utils.matching.distinct_places. Seul venues.canonical_venue_id est remis à vide : aucun lieu
supprimé ni renommé. Les sorties retrouvent leur vraie salle à la collecte suivante.

Usage (depuis scrapers/) :
  python -m tools.separer_lieux                    # (défaut) lecture seule : liste
  python -m tools.separer_lieux --apply            # écrit le fichier de retour, puis la base
  python -m tools.separer_lieux --rollback FICHIER

À lancer APRÈS la mise en ligne de la règle, sinon la collecte refusionne les lieux.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tools.backfill_db import begin, connect, fetch_dicts  # noqa: E402
from utils.matching import distinct_places  # noqa: E402

# Relus un par un le 23/12/2026 : les autres écarts sont des fautes de frappe ou une deuxième entrée.
RELUS = {
    "Little Villette", "Théâtre Paris-Villette", "Comédie des Champs-Elysées", "Rex Club", "Club Montparnasse",
    "Théâtre Montparnasse", "Théâtre du Petit Montparnasse", "Théâtre de Poche - Montparnasse",
    "La Manufacture des Abbesses", "Église Saint-Michel des Batignolles", "Moulin Rouge",
    "Musée National de la Marine / Palais de Chaillot", "Comédie-Française – Studio-Théâtre",
    "Bibliothèque de l'Hôtel de Ville", "Espace Reuilly", "Galerie Colbert", "Gymnase Saint-Germain",
    "Piscine Saint-Germain", "La Canopée - Forum des Halles", "Villa Belleville",
}

SQL = """
SELECT v.id::text AS id, v.name, v.address, v.canonical_venue_id::text AS canonical,
       c.name AS canonical_name, c.address AS canonical_address,
       (SELECT count(*) FROM events e WHERE e.venue_id = c.id AND e.status = 'active'
          AND coalesce(e.end_date, e.start_date) >= now()) AS upcoming
FROM venues v JOIN venues c ON c.id = v.canonical_venue_id
"""


def plan(rows: list) -> list:
    out = [r for r in rows if distinct_places(
        {"name": r["name"], "address": r["address"]},
        {"name": r["canonical_name"], "address": r["canonical_address"]}) and r["name"] in RELUS]
    return sorted(out, key=lambda r: (-r["upcoming"], r["name"]))


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = p.add_mutually_exclusive_group()
    g.add_argument("--apply", action="store_true")
    g.add_argument("--rollback", metavar="FICHIER")
    a = p.parse_args(argv)
    if a.rollback:
        with open(a.rollback, encoding="utf-8") as f:
            rows = json.load(f)
        sql = "UPDATE venues SET canonical_venue_id = %s WHERE id = %s AND canonical_venue_id IS NULL"
        params = [(r["canonical"], r["id"]) for r in rows]
    else:
        with connect() as conn:
            rows = plan(fetch_dicts(conn, SQL))
        for r in rows:
            print(f"  {r['name']} ({r['address']})  ≠  {r['canonical_name']} ({r['canonical_address']}) · {r['upcoming']} à venir")
        print(f"[lieux] {len(rows)} lieux à séparer")
        if not a.apply or not rows:
            return 0
        path = f"lieux_rollback_{datetime.now():%Y%m%d_%H%M%S}.json"
        with open(path, "x", encoding="utf-8") as f:
            json.dump(rows, f, ensure_ascii=False)
        print(f"[lieux] fichier de retour : {os.path.abspath(path)}")
        sql = "UPDATE venues SET canonical_venue_id = NULL WHERE canonical_venue_id = %s AND id = %s"
        params = [(r["canonical"], r["id"]) for r in rows]
    with connect(write=True) as conn:
        begin(conn)
        n = 0
        with conn.cursor() as cur:
            for x in params:
                cur.execute(sql, x)
                n += cur.rowcount
        conn.commit()
    print(f"[lieux] {n} lieux modifiés sur {len(params)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
