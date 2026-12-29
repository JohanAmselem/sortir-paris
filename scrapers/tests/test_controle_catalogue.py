"""Contrôle du catalogue : corrections gardées, paires à relire, titres courts (CAT-005, CAT-007, CAT-009).

Les tests « base » demandent une base locale : TEST_DATABASE_URL=postgres://… (jamais la vraie)."""

import json
import os
from datetime import datetime, timedelta, timezone

import pytest

from pipelines.dedup import conflict, find_duplicates
from pipelines.pairs import event_pairs, venue_pairs
from pipelines.short_titles import plan_titles
from pipelines.venue_links import same_place
from pipelines.venues import _elsewhere
from utils.short_titles import LONG, SHORT_MAX, cut, soften

DAY = datetime(2027, 1, 14, 19, 0, tzinfo=timezone.utc)


def row(i, title, source, start=DAY, **k):
    return {"id": i, "title": title, "source": source, "start_date": start, "end_date": None, "status": "active", "quality_score": 80,
            "created_at": DAY, "price_status": "paid", "has_image": True, "canonical_venue": "v", "lat": 48.88, "lng": 2.34,
            "venue_name": "Théâtre 14", "venue_own_name": "Théâtre 14", "zip_code": "75014", "time_known": True, **k}


# ── paires (CAT-005) ──

def test_close_titles_are_proposed_never_merged():
    rows = [row("a", "Harems", "theatreonline", DAY - timedelta(hours=8)), row("b", "« Harems » au Théâtre 14", "paris_opendata"),
            row("c", "Un tout autre spectacle", "billetreduc")]
    assert find_duplicates([dict(r) for r in rows]) == {}
    assert [(a, b) for a, b, _ in event_pairs(rows)] == [("a", "b")]


def test_two_hours_of_one_source_are_not_proposed():
    rows = [row("a", "Le Lac des Cygnes", "ticketmaster"), row("b", "Le Lac des Cygnes", "ticketmaster", DAY + timedelta(hours=4))]
    assert event_pairs(rows) == []


def test_two_sessions_said_by_hand_stay_apart():
    a, b = row("a", "Fakear", "ticketmaster"), row("b", "Fakear", "venue_olympia")
    assert len(find_duplicates([dict(a), dict(b)])) == 1
    a["apart"], b["apart"] = ["b"], ["a"]
    assert conflict(a, b) and find_duplicates([a, b]) == {} and event_pairs([a, b]) == []


def test_the_corrected_card_stays_the_shown_one():
    a, b = row("a", "Fakear", "billetreduc"), row("b", "Fakear", "ticketmaster")
    assert find_duplicates([dict(a), dict(b)]) == {"a": "b"}
    assert find_duplicates([{**a, "corrected": True}, dict(b)]) == {"b": "a"}


def test_venues_at_one_address():
    v = {"zip_code": "75018", "canonical_venue_id": None, "upcoming": 3, "address": None}
    olympia = {**v, "id": "a", "name": "L'Olympia", "lat": 48.8702, "lng": 2.3283}
    coquatrix = {**v, "id": "b", "name": "L'Olympia - Bruno Coquatrix", "lat": 48.8702, "lng": 2.3283}
    other = {**v, "id": "c", "name": "Café de la Paix", "lat": 48.8702, "lng": 2.3283}
    assert [(a, b) for a, b, _ in venue_pairs([olympia, coquatrix, other])] == [("a", "b")]
    apart = [{**olympia, "apart": ["b"]}, {**coquatrix, "apart": ["a"]}]
    assert venue_pairs(apart) == []
    keys = {"_key": "olympia", "_nn": "olympia"}
    assert same_place({**olympia, **keys}, {**coquatrix, **keys}) and not same_place({**apart[0], **keys}, {**apart[1], **keys})


# ── titres courts (CAT-007) ──

@pytest.mark.parametrize("title, expected", [
    ("HOMMAGE À ROSTROPOVITCH | Astrig Siranossian", "Hommage à Rostropovitch | Astrig Siranossian"),
    ("5 Mo au MAC VAL : cinq artistes", "5 Mo au MAC VAL : cinq artistes"),
    ("GIMS", "GIMS"), ("SCH · Stade de France", "SCH · Stade de France"), ("Concert ACHOR AP-HP", "Concert ACHOR AP-HP"),
    ("DJ SET UGC MK2", "DJ SET UGC MK2"), ("Un soir à l'Olympia", "Un soir à l'Olympia"),
])
def test_shouted_words_are_softened(title, expected):
    assert soften(title) == expected


def test_an_official_artist_name_is_kept():
    assert soften("THIS IS LORELEI", ["THIS IS LORELEI"]) == "THIS IS LORELEI"
    assert soften("TAKASHI ARAI - Tomorrow's History", ["TAKASHI ARAI"]) == "TAKASHI ARAI - Tomorrow's History"


@pytest.mark.parametrize("title, expected", [
    ("Lady Liberté : le Musée des Arts et Métiers raconte la construction de la statue dans une exposition immersive", "Lady Liberté"),
    ("(DOUBLE RENCONTRE) Auschwitz à l’épreuve de l’intelligence artificielle : entre falsification et transmission",
     "Auschwitz à l’épreuve de l’intelligence artificielle"),
    ("Visite guidée : Le musée Cognacq Jay ou comment être à la mode au 18è siècle par Danielle Martin-Dupont", "Visite guidée : Le musée Cognacq Jay"),
    ("Quand deux chœurs américains font vibrer l'église Saint-Sulpice : un concert exceptionnel et gratuit à Paris", None),
])
def test_a_sentence_gets_a_proposal(title, expected):
    assert len(title) > LONG
    assert cut(title) == expected


def test_the_same_head_keeps_what_differs():
    rows = [(f"Paris sport proximité : {x} au centre sportif Jacqueline Auriol, sans inscription, pour tous", None, [])
            for x in ("badminton et tennis de table", "yoga et boxe française")]
    shorts = [p["short"] for p in plan_titles(rows)]
    assert shorts == ["Paris sport proximité : badminton et tennis de table", "Paris sport proximité : yoga et boxe française"]
    assert all(len(s) <= SHORT_MAX and p["state"] == "proposed" for s, p in zip(shorts, plan_titles(rows)))


# ── corrections (CAT-009) ──

def test_the_address_before_the_correction_is_still_recognised():
    here = {"name": "Le Paris", "address": "23 avenue des Champs-Élysées"}
    venue = {"name": "Le Paris", "address": "4 rue du Bac"}
    other = {"name": "Le Paris Montparnasse", "address": "43 avenue du Maine"}
    gaite = {"name": "Gaîté Montparnasse", "address": "26 rue de la Gaîté"}
    assert _elsewhere(other, gaite)
    assert not _elsewhere(other, {**gaite, "address_before": "43 avenue du Maine"}) and not _elsewhere(here, venue)


URL = os.getenv("TEST_DATABASE_URL", "")
base = pytest.mark.skipif("127.0.0.1" not in URL and "localhost" not in URL, reason="base locale absente")
SOURCE = "test_controle"


def raw(i, **k):
    start = (datetime.now(timezone.utc) + timedelta(days=20 + i)).replace(hour=19, minute=0, second=0, microsecond=0)
    return {"source": SOURCE, "source_id": f"t{i}", "title": f"Essai de correction numéro {i} zèbre", "start_date": start.isoformat(), "end_date": None,
            "time_known": True, "price_min": 2000, "price_max": 2000, "is_free": False, "price_status": "paid", "slug": f"essai-correction-{i}",
            "event_status": "active", "is_online": False, "category_slug": "concerts", "venue_name": "Salle d'essai du zèbre bleu",
            "venue_address": "1 rue de l'Essai", "venue_zip": "75011", "description": "Un concert d'essai, avec des musiciens et du public.",
            "image_url": "https://exemple.test/a.jpg", "booking_url": f"https://exemple.test/{i}", **k}


def one(cur, sql, *p):
    cur.execute(sql, p)
    return cur.fetchone()


def correct(cur, eid, field, value, main=None):
    """Comme la page de contrôle : la correction, avec ce que disait la source, puis la fiche."""
    cols = main or list(value)
    before = one(cur, "SELECT catalog_pick(to_jsonb(e), %s::jsonb) FROM events e WHERE id = %s", json.dumps(dict.fromkeys(cols)), eid)[0]
    cur.execute("INSERT INTO catalog_corrections (event_id, field, value, source_value, reason) VALUES (%s, %s, %s, %s, 'essai')",
                (eid, field, json.dumps(value), json.dumps(before)))
    sets = ", ".join(f"{c} = (jsonb_populate_record(e, %s::jsonb)).{c}" for c in value)
    cur.execute(f"UPDATE events e SET {sets} WHERE id = %s", [json.dumps(value)] * len(value) + [eid])


@pytest.fixture
def conn():
    import psycopg2
    c = psycopg2.connect(URL)
    yield c
    c.rollback()
    with c.cursor() as cur:
        cur.execute("DELETE FROM events WHERE source = %s", (SOURCE,))
        cur.execute("DELETE FROM venues WHERE name LIKE 'Salle d''essai du zèbre%%'")
    c.commit()
    c.close()


@base
def test_ten_corrections_survive_two_imports(conn):
    from pipelines.ingest import run_pipeline
    from pipelines.maintenance import promote_geocoded, reclassify_categories

    events = [raw(i) for i in range(10)]
    run_pipeline([dict(e) for e in events], SOURCE, conn=conn)
    cur = conn.cursor()
    ids = {sid: eid for sid, eid in _all(cur, "SELECT source_id, id::text FROM events WHERE source = %s", SOURCE)}
    assert len(ids) == 10
    other_cat = one(cur, "SELECT id::text FROM categories WHERE slug = 'theatre'")[0]
    other_venue, source_venue = one(cur, "SELECT id::text FROM venues WHERE name = 'La Cigale' LIMIT 1")[0], one(cur, "SELECT venue_id::text FROM events WHERE id = %s", ids["t0"])[0]
    new_start = (datetime.now(timezone.utc) + timedelta(days=40)).replace(microsecond=0).isoformat()
    date = {"start_date": new_start, "end_date": None, "time_known": True, "days_known": "unknown", "sessions": None}
    fixes = [("t0", "title", {"title": "Le bon titre"}, None), ("t1", "title", {"title": "Un autre bon titre"}, None),
             ("t2", "date", date, ["start_date", "time_known"]), ("t3", "date", date, ["start_date", "time_known"]),
             ("t4", "venue", {"venue_id": other_venue}, None),
             ("t5", "price", {"price_min": 3500, "price_max": 3500, "is_free": False, "price_status": "paid", "price_from": False}, ["price_min", "price_max", "price_status"]),
             ("t6", "price", {"price_min": 0, "price_max": 0, "is_free": True, "price_status": "free", "price_from": False}, ["price_min", "price_max", "price_status"]),
             ("t7", "category", {"category_id": other_cat}, None),
             ("t8", "state", {"status": "draft"}, None), ("t9", "state", {"ticket_shown": "sold_out"}, None)]
    for sid, field, value, main in fixes:
        correct(cur, ids[sid], field, value, main)
    conn.commit()

    def kept():
        return [one(cur, "SELECT jsonb_populate_record(e, k.value) IS NOT DISTINCT FROM e FROM events e JOIN catalog_corrections k ON k.event_id = e.id WHERE e.id = %s", ids[sid])[0]
                for sid, *_ in fixes]

    assert kept() == [True] * 10
    for _ in range(2):
        run_pipeline([dict(e) for e in events], SOURCE, conn=conn)
        reclassify_categories(conn)
        promote_geocoded(conn)
        assert kept() == [True] * 10
    assert one(cur, "SELECT count(*) FROM catalog_corrections k JOIN events e ON e.id = k.event_id WHERE e.source = %s AND source_now IS NOT NULL", SOURCE)[0] == 0

    # la source change d'avis : la correction reste, sa nouvelle version est notée
    events[0]["title"], events[5]["price_min"], events[5]["price_max"] = "Encore un autre titre zèbre", 4200, 4200
    run_pipeline([dict(e) for e in events], SOURCE, conn=conn)
    assert kept() == [True] * 10
    assert one(cur, "SELECT source_now ->> 'title' FROM catalog_corrections WHERE event_id = %s", ids["t0"])[0] == "Encore un autre titre zèbre"
    assert one(cur, "SELECT source_now ->> 'price_min' FROM catalog_corrections WHERE event_id = %s", ids["t5"])[0] == "4200"
    # une fiche masquée se termine quand même
    cur.execute("UPDATE events SET status = 'expired' WHERE id = %s", (ids["t8"],))
    assert one(cur, "SELECT status FROM events WHERE id = %s", ids["t8"])[0] == "expired"
    # correction levée : l'import suivant remet ce que dit la source
    cur.execute("UPDATE catalog_corrections SET lifted_at = now() WHERE event_id = %s", (ids["t0"],))
    conn.commit()
    run_pipeline([dict(e) for e in events], SOURCE, conn=conn)
    assert one(cur, "SELECT title FROM events WHERE id = %s", ids["t0"])[0] == "Encore un autre titre zèbre"
    assert source_venue


@base
def test_a_corrected_address_stays_and_no_second_venue_appears(conn):
    from pipelines.ingest import run_pipeline

    run_pipeline([raw(1)], SOURCE, conn=conn)
    cur = conn.cursor()
    vid = one(cur, "SELECT venue_id::text FROM events WHERE source = %s", SOURCE)[0]
    cur.execute("""INSERT INTO catalog_corrections (venue_id, field, value, source_value, reason)
                   VALUES (%s, 'address', '{"address": "88 avenue Exacte", "zip_code": "75011"}', '{"address": "1 rue de l''Essai", "zip_code": "75011"}', 'essai')""", (vid,))
    cur.execute("UPDATE venues SET address = '88 avenue Exacte' WHERE id = %s", (vid,))
    conn.commit()
    for _ in range(2):
        run_pipeline([raw(1)], SOURCE, conn=conn)
        assert one(cur, "SELECT venue_id::text FROM events WHERE source = %s", SOURCE)[0] == vid
        assert one(cur, "SELECT address FROM venues WHERE id = %s", vid)[0] == "88 avenue Exacte"
    cur.execute("UPDATE venues SET address = '1 rue de l''Essai' WHERE id = %s", (vid,))  # une étape qui réécrirait l'adresse
    assert one(cur, "SELECT address FROM venues WHERE id = %s", vid)[0] == "88 avenue Exacte"
    assert one(cur, "SELECT count(*) FROM venues WHERE name LIKE 'Salle d''essai du zèbre%%'")[0] == 1


def _all(cur, sql, *p):
    cur.execute(sql, p)
    return cur.fetchall()
