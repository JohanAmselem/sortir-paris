"""22/12/2026 : sorties non revérifiées (R1), même artiste au même créneau (R5), sources
muettes (R8), titres d'article / lieux en capitales / licences (R11)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

import cron
from pipelines import maintenance as m
from pipelines.dedup import find_duplicates, is_duplicate, same_artist_slot
from sources import BY_NAME, SourceSpec
from tools.backfill_affichage import plan
from utils.descriptions import clean_description, clean_short_desc
from utils.titles import clean_display_title, strip_seo_tail, venue_display_name
from validation import validate

NOW = datetime(2026, 12, 22, 12, tzinfo=timezone.utc)


# ─────────────── R5 : même tête d'affiche, même salle, même heure ───────────────

def row(id_, source, title, hour=20, minute=0, venue="V1", venue_name="Casino de Paris", **kw):
    start = datetime(2027, 1, 7, hour - 1, minute, tzinfo=timezone.utc)
    return {"id": id_, "source": source, "title": title, "start_date": start, "end_date": None,
            "status": "active", "quality_score": 80, "created_at": NOW, "price_status": "unknown",
            "has_image": True, "canonical_venue": venue, "lat": None, "lng": None,
            "venue_name": venue_name, "venue_own_name": venue_name, "zip_code": None, "time_known": True, **kw}


@pytest.mark.parametrize("a,b", [
    ("Gus : Givré", "Gus Illusionniste"),
    ("Eric Fraticelli", "Eric Fraticelli dans 30 ans, what happened ?"),
    ("Les Accents et Andreas Scholl", "Andreas Scholl, contre-ténor"),
    ("Outlander : Echoes Through The Highlands", "Outlander in Concert"),
])
def test_same_artist_same_slot_is_one_event(a, b):
    x, y = row("1", "sortiraparis", a), row("2", "ticketmaster", b)
    assert is_duplicate(x, y) and is_duplicate(y, x)
    assert find_duplicates([row("1", "offi", a), row("2", "ticketmaster", b)])


@pytest.mark.parametrize("a,b", [
    ("Hamlet", "Le Malade imaginaire"),                                 # deux salles d'un théâtre
    ("Festival Présences : Ensemble A", "Festival Présences : Quatuor B"),  # même cycle
    ("Vivaldi : Les Quatre Saisons", "Vivaldi : Gloria"),                # même répertoire
    ("Gus : Givré", "Atelier magie avec Gus"),                          # activité dérivée
    ("Gus : Givré", "Pack Gus : deux spectacles en un"),
    ("Paul Mirabel : Par amour", "Paul Taylor : So British"),           # un prénom ne suffit pas
])
def test_distinct_shows_same_slot_stay_apart(a, b):
    assert not is_duplicate(row("1", "offi", a), row("2", "ticketmaster", b))


def test_same_artist_needs_same_hour_same_venue_known_times():
    a = row("1", "offi", "Gus : Givré")
    assert not same_artist_slot(a, row("2", "ticketmaster", "Gus Illusionniste", hour=21))
    assert not same_artist_slot(a, row("2", "ticketmaster", "Gus Illusionniste", venue="V2"))
    assert not same_artist_slot(a, row("2", "ticketmaster", "Gus Illusionniste", time_known=False))
    assert not same_artist_slot(a, row("2", "allocine", "Gus Illusionniste"))


# ─────────────── R1 : masquage ───────────────

class FakeConn:
    def __init__(self, rows):
        self.rows, self.sql, self.rolled = rows, [], 0

    def cursor(self):
        return self

    __enter__ = cursor

    def __exit__(self, *a):
        return None

    def execute(self, sql, params=None):
        self.sql.append((sql, params))
        self.rowcount = len((params or {}).get("ids", []))

    def fetchall(self):
        return self.rows

    def commit(self):
        pass

    def rollback(self):
        self.rolled += 1


def test_mask_hides_stale_events_with_their_stale_duplicates():
    conn = FakeConn([("a", "offi", True, 100), ("b", "offi", True, 100), ("c", "dice", False, 0)])
    assert m.mask_stale_events(conn) == 3
    assert conn.sql[-1][0] is m.MASK_STALE_SQL and conn.sql[-1][1]["ids"] == ["a", "b", "c"]


def test_mask_guard_writes_nothing_and_reports():
    conn = FakeConn([(str(i), "offi", True, 100) for i in range(26)])
    with pytest.raises(m.StaleGuard, match="26 sorties sur 100"):
        m.mask_stale_events(conn)
    assert len(conn.sql) == 1  # lecture seule
    assert m.mask_stale_events(FakeConn([(str(i), "offi", True, 100) for i in range(25)])) == 25


def test_mask_nothing_to_do():
    assert m.mask_stale_events(FakeConn([])) == 0


def test_reingestion_republishes_and_other_steps_leave_masked_rows_alone():
    from pipelines.ingest import _UPDATE_SETS

    sets = dict(_UPDATE_SETS)
    assert sets["status"] == "%(status)s"
    assert sets["quality_reasons"] == "%(quality_reasons)s::jsonb"  # remplacées, pas ajoutées
    assert "IN ('draft', 'active')" in m.PROMOTE_SQL
    assert "interval '60 days'" in m.PURGE_SQL  # terminées depuis 60 jours seulement


# ─────────────── R8 : sources muettes ───────────────

def test_silent_sources():
    specs = [SourceSpec("a", "g", "x"), SourceSpec("b", "g", "x"), SourceSpec("c", "g", "x", blocked="HTTP 403"),
             SourceSpec("d", "g", "x", enabled=False), SourceSpec("new", "g", "x"), SourceSpec("venues", "g", "x")]
    old = NOW - timedelta(days=10)
    last = {"a": NOW - timedelta(hours=20), "b": old, "c": old, "d": old,
            "venue_pleyel": old, "venue_olympia": NOW}
    problems, known = cron.silent_sources(last, specs, NOW)
    assert problems == ["b: no successful run since 2026-12-12 (10 days)"]
    assert known == ["c: no successful run since 2026-12-12 (10 days) — HTTP 403"]
    last["venue_olympia"] = old
    assert any(p.startswith("venues:") for p in cron.silent_sources(last, specs, NOW)[0])


def test_offi_is_a_known_blocked_source():
    assert BY_NAME["offi"].enabled and "403" in BY_NAME["offi"].blocked


# ─────────────── R11 : affichage ───────────────

@pytest.mark.parametrize("title,venue,expected", [
    ("Gus : Givré au Casino de Paris en décembre 2026", "CASINO DE PARIS", "Gus : Givré"),
    ("ABBA GOLD à la Salle Pleyel à Paris en mars 2027", "Salle Pleyel", "ABBA GOLD"),
    ("Orelsan à Bercy en décembre 2026 : quels prix pour les 15 concerts ?", "Accor Arena", "Orelsan"),
    ("Napo reprend à la Comédie Bastille à Paris en septembre 2026", "Comédie Bastille", "Napo"),
    ("The Loop au Théâtre Saint-Georges à Paris jusqu’en janvier 2027", "Théâtre Saint-Georges", "The Loop"),
    # dans le doute, inchangé
    ("Fondation Louis Vuitton : une exposition annoncée en 2027", "Fondation Louis Vuitton", None),
    ("La Star Academy fête ses 25 ans à La Défense Arena en avril 2027", "Paris La Défense Arena", None),
    ("Salon de l’Agriculture 2027 à Paris : Séraffine, la vache égérie", "Porte de Versailles", None),
    ("Marcel Duchamp au Grand Palais : la rétrospective événement de 2027", "Grand Palais", None),
    ("Lady Diana : ses robes cultes au cœur d'une exposition au musée des Arts décoratifs en 2027",
     "Musée des Arts décoratifs", None),
])
def test_seo_tail(title, venue, expected):
    assert strip_seo_tail(title, [venue]) == (expected or title)


def test_seo_tail_only_for_articles():
    t = "Un soir au Casino de Paris en décembre 2026"
    assert clean_display_title(t, source="ticketmaster", venue_names=["Casino de Paris"]) == t


@pytest.mark.parametrize("name,expected", [
    ("THEATRE DES VARIETES", "Théâtre des Variétés"),
    ("CASINO DE PARIS", "Casino de Paris"),
    ("THEATRE LA PEPINIERE", "Théâtre La Pépinière"),
    ("LE SOLO A PARIS", "Le Solo à Paris"),
    ("TEP ALAIN MIMOUN", "TEP Alain Mimoun"),
    ("Le BAL", "Le BAL"), ("RueWATT", "RueWATT"), ("IRCAM", "IRCAM"), ("FVTVR", "FVTVR"), (None, None),
])
def test_venue_display_name(name, expected):
    assert venue_display_name(name) == expected


def test_venue_rename_keeps_matching_key():
    from utils.matching import normalize_venue_name

    for n in ("THEATRE DES VARIETES", "LE SOLO A PARIS", "ELYSEE MONTMARTRE", "THEATRE DE L'OEUVRE"):
        assert normalize_venue_name(venue_display_name(n)) == normalize_venue_name(n)


@pytest.mark.parametrize("text,start", [
    ("LIVE NATION PRÉSENTE : ROLE MODEL L-R-25-3202 / L-R-22-1699Achat limité à 6 billets par commande."
     "Role Model s’est d’abord fait remarquer avec son premier album.", "Role Model s’est"),
    ("Live Nation (L-R-25-3202 / L-R-22-1699) présenteTHIRTY SECONDS TO MARS a annoncé sa tournée mondiale.", "THIRTY"),
    ("Auguri et YA Prod présententLicences : L-R-21-13470 / 13541MAGIC SYSTEM fête trente ans de tubes.", "MAGIC"),
    ("Achat limité à 6 billets par acheteur. Il y a des morceaux qui n’ont jamais quitté les pistes.", "Il y a"),
])
def test_licence_header_removed(text, start):
    assert clean_description(text).startswith(start)


def test_description_edge_cases():
    assert clean_description("GERARD DROUOT PRODUCTIONS - L-R-21-11645/13065") is None
    for t in ("Le musée célèbre les 30 ans de la licence Pokémon, du 16 avril 2026 au 18 avril 2027.",
              "Festival 2026-2027 : 12 000 spectateurs attendus, dès 19 h 30, au 01 42 00 00 00.", None, ""):
        assert clean_description(t) == t
    old = "X PRÉSENTE : L-R-25-3202 Une vraie description assez longue pour être gardée telle quelle."
    new = clean_description(old)
    assert clean_short_desc(old[:40] + "…", old, new) == new


def test_validation_applies_the_display_rules():
    ev, hard, _, _ = validate({
        "source": "ticketmaster", "source_id": "1", "title": "Role Model",
        "start_date": (NOW + timedelta(days=30)).isoformat(), "venue_name": "ELYSEE MONTMARTRE",
        "description": "LIVE NATION PRÉSENTE : ROLE MODEL L-R-25-3202Role Model revient avec un album très attendu.",
        "short_desc": "LIVE NATION PRÉSENTE : ROLE MODEL L-R-25-3202Role…",
    }, now=NOW)
    assert not hard
    assert ev.venue_name == "Élysée Montmartre"
    assert ev.description.startswith("Role Model revient") and ev.short_desc.startswith("Role Model revient")


def test_backfill_plan_lists_only_changes():
    events = [{"id": "1", "source": "sortiraparis", "title": "Gus : Givré au Casino de Paris en décembre 2026",
               "description": "ok", "short_desc": None, "venue_name": "CASINO DE PARIS", "canonical_venue_name": None}]
    got = plan(events, [{"id": "v", "name": "CASINO DE PARIS"}, {"id": "w", "name": "Le Trianon"}])
    assert [(c["table"], c["field"], c["new"]) for c in got] == [
        ("events", "title", "Gus : Givré"), ("venues", "name", "Casino de Paris")]
