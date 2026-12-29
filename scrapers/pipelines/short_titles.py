"""Titres courts des fiches affichées (CAT-007, 29/12/2026) : étape « titles » de `python cron.py --post`.

catalog_titles garde la décision par titre d'origine : la même phrase, réimportée ou jouée dix soirs, n'est
relue qu'une fois. Les capitales adoucies s'appliquent seules ; une phrase raccourcie attend une relecture.
"""

from __future__ import annotations

from collections import Counter, defaultdict

from utils.short_titles import LONG, cut, soften

ROWS_SQL = """
SELECT e.title, min(v.name), coalesce(array_agg(DISTINCT a.name) FILTER (WHERE a.origin = 'source'), '{}')
FROM events e LEFT JOIN venues v ON v.id = e.venue_id LEFT JOIN event_artists a ON a.event_id = e.id
WHERE e.status = 'active' AND e.canonical_event_id IS NULL
  AND coalesce(e.end_date, e.start_date) >= now() - interval '6 hours'
GROUP BY e.title
"""

# Une décision (« ok », « refused », ou un titre écrit à la main) ne bouge plus ; une proposition suit la règle.
SAVE_SQL = """
INSERT INTO catalog_titles (title, short, state, rule) VALUES (%(title)s, %(short)s, %(state)s, %(rule)s)
ON CONFLICT (title) DO UPDATE SET short = EXCLUDED.short, state = EXCLUDED.state, rule = EXCLUDED.rule
WHERE catalog_titles.reviewed_at IS NULL
  AND (catalog_titles.short, catalog_titles.state, catalog_titles.rule) IS DISTINCT FROM (EXCLUDED.short, EXCLUDED.state, EXCLUDED.rule)
"""

SHOW_SQL = """
UPDATE events e SET short_title = t.short
FROM (SELECT e2.id, c.short FROM events e2 LEFT JOIN catalog_titles c ON c.title = e2.title AND c.state = 'ok'
      WHERE e2.short_title IS DISTINCT FROM c.short AND e2.status IN ('active', 'draft')) t
WHERE e.id = t.id
"""

CLEAN_SQL = """
DELETE FROM catalog_titles t WHERE t.reviewed_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.title = t.title AND e.status IN ('active', 'draft'))
"""


def plan_titles(rows) -> list:
    """Pur : [(titre, lieu, artistes officiels)] → lignes de catalog_titles."""
    out, by_short = [], defaultdict(list)
    for title, venue, artists in rows:
        if len(title) > LONG:
            p = {"title": title, "short": cut(title, venue), "state": "proposed", "rule": "cut"}
            by_short[p["short"]].append((p, venue))
            out.append(p)
        else:
            soft = soften(title, artists)
            if soft != title:
                out.append({"title": title, "short": soft, "state": "ok", "rule": "caps"})
    for short, same in by_short.items():
        if short and len(same) > 1:  # « Paris sport proximité » vingt fois : on garde l'activité
            for p, venue in same:
                p["short"] = cut(p["title"], venue, longer=True)
    return out


def show_short_titles(conn) -> int:
    from pipelines.ingest import _exec_many

    with conn.cursor() as cur:
        cur.execute(ROWS_SQL)
        plan = plan_titles(cur.fetchall())
        _exec_many(cur, SAVE_SQL, plan)
        cur.execute(CLEAN_SQL)
        cur.execute(SHOW_SQL)
        n = cur.rowcount
    conn.commit()
    kinds = Counter(p["rule"] if p["short"] else "à écrire" for p in plan)
    print(f"[titles] {n} fiches mises à jour ; capitales adoucies {kinds['caps']}, phrases à relire {kinds['cut']}, à écrire {kinds['à écrire']}")
    return n
