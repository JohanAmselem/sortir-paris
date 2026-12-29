"""Séances, nature et sens du prix (CAT-002, CAT-003, CAT-004, CAT-006)."""

from datetime import datetime, timedelta, timezone

import pytest

from pipelines.facts import merge_facts
from pipelines.ingest import _write_facts
from spiders.openagenda import parse_event
from utils.event import make_event
from utils.nature import nature_of
from utils.normalize import humour_state
from utils.price_terms import price_terms
from utils.series import collapse_series
from utils.sessions import pack_sessions, sessions_dropped
from validation import validate

NOW = datetime(2026, 12, 28, 12, tzinfo=timezone.utc)


def at(day, hour=19, month=1, year=2027):
    return datetime(year, month, day, hour, tzinfo=timezone.utc)


# ── séances ──

def test_sessions_are_sorted_unique_and_keep_the_common_length():
    starts, minutes = pack_sessions([(at(3), at(3, 21)), (at(2), at(2, 21)), (at(3), None), (None, None)])
    assert starts == [at(2).isoformat(), at(3).isoformat()] and minutes == 120


def test_a_series_keeps_every_session_and_its_price_range():
    rows = [make_event(source="x", source_id=str(i), title="Le Fantôme", start=f"2027-01-{d:02d}T{h}:00:00", venue_name="Théâtre",
                       price_raw=p) for i, (d, h, p) in enumerate([(2, 15, "20 €"), (2, 20, "149 €"), (3, 15, "35 €"), (7, 19, "35 €")])]
    s = collapse_series(rows, "x")[0]
    assert s["days_known"] == "all" and len(s["sessions"]) == 4
    assert (s["price_min"], s["price_max"]) == (2000, 14900)


def test_openagenda_gives_all_its_days():
    raw = {"uid": 1, "title": {"fr": "Atelier"}, "location": {"name": "Lieu", "postalCode": "75011"}, "timings": [
        {"begin": "2027-01-04T10:00:00+01:00", "end": "2027-01-04T12:00:00+01:00"},
        {"begin": "2027-01-06T10:00:00+01:00", "end": "2027-01-06T12:00:00+01:00"}]}
    e = parse_event(raw, agenda_uid=1, agenda_slug="a", now=NOW)
    assert e["days_known"] == "all" and len(e["sessions"]) == 2 and e["session_minutes"] == 120


def test_a_collapse_of_the_calendar_is_seen():
    before = [at(d).isoformat() for d in range(1, 21)]
    assert sessions_dropped(before, before[:5], NOW)
    assert not sessions_dropped(before, before[:15], NOW)
    assert not sessions_dropped(before[:4], [], NOW)  # trop peu de dates pour conclure


# ── ce que retient la fiche ──

def member(id="a", source="ticketmaster", days="all", sessions=(), **kw):
    return {"id": id, "source": source, "title": "Pièce", "category": "theatre", "venue": "Théâtre", "start_date": at(2), "end_date": at(17),
            "time_known": True, "price_min": 2000, "price_max": 2000, "price_status": "paid", "days_known": days, "sessions": list(sessions) or None,
            "session_minutes": None, "price_from": False, "price_group": False, "price_condition": None, "entry_mode": None,
            "read_at": NOW - timedelta(hours=8), **kw}


def test_the_days_of_a_duplicate_serve_the_shown_card():
    canon = member("a", "offi", "unknown")
    out = merge_facts(canon, [canon, member("b", sessions=[at(2), at(3), at(17)])], NOW)
    assert out["days_known"] == "all" and out["sessions"] == [at(2), at(3), at(17)]


def test_a_partial_calendar_never_passes_for_the_whole_run():
    canon = member("a", "offi", "unknown")
    out = merge_facts(canon, [canon, member("b", sessions=[at(2), at(3), at(8)])], NOW)
    assert out["days_known"] == "next" and out["sessions"] == [at(2)]
    old = member("b", sessions=[at(2), at(17)], read_at=NOW - timedelta(days=6))
    assert merge_facts(canon, [canon, old], NOW)["days_known"] == "unknown"


def test_a_period_alone_affirms_no_day():
    canon = member("a", "offi", "unknown")
    assert merge_facts(canon, [canon], NOW)["days_known"] == "unknown"


def test_from_price_when_ticket_offices_differ():
    canon = member("a")
    assert merge_facts(canon, [canon, member("b", price_max=14900)], NOW)["price_from"] is True
    assert merge_facts(canon, [canon, member("b", price_max=2200)], NOW)["price_from"] is False  # frais de billetterie


# ── nature ──

@pytest.mark.parametrize("title, category, expected", [
    ("Idée Cadeau Noël à Paris : offrir un Bon Cadeau de cours de danse", "danse", "bon_cadeau"),
    ("Pass annuel Musée d'Orsay", "expos", "pass"),
    ("Cours de salsa débutants", "danse", "cours"),
    ("Stage de théâtre enfants", "theatre", "cours"),
    ("Dîner de Noël sur un toit", None, "repas"),
    ("Dîner-spectacle au cabaret", "spectacles", "sortie"),
    ("Travaux du Cours Florent", "theatre", "sortie"),
    ("Un cadeau empoisonné", "theatre", "sortie"),
    ("Atelier céramique", "ateliers", "sortie"),
    ("Passion simple", "theatre", "sortie"),
    ("La Cour des miracles", "theatre", "sortie"),
])
def test_nature(title, category, expected):
    assert nature_of(title, category, start=at(2), end=at(2, 21)) == expected


def test_a_weekly_workshop_is_a_class_and_a_museum_a_place():
    assert nature_of("Atelier poterie", "ateliers", start=at(2), end=at(2, month=6)) == "cours"
    assert nature_of("Collection permanente", "expos", start=at(2), end=at(2, year=2028)) == "lieu"


# ── prix ──

@pytest.mark.parametrize("text, key, expected", [
    ("À partir de 15 €", "price_from", True),
    ("Tarif unique 15 €", "price_from", False),
    ("154,50 € par groupe (2 à 6 joueurs)", "price_group", True),
    ("Visite de groupe : 12 € par personne", "price_group", False),
    ("Solo : 48 € par personne. Duo : 84 € pour deux personnes.", "price_group", False),
    ("119 € par équipe", "price_group", True),
    ("Entrée libre, consommation obligatoire", "price_condition", "consommation"),
    ("Adhésion obligatoire de 2 €", "price_condition", "adhesion"),
    ("Sortie au chapeau", "price_condition", "chapeau"),
    ("Entrée libre dans la limite des places", "entry_mode", "open"),
    ("Entrée libre sur réservation", "entry_mode", "registration"),
    ("Gratuit, sans réservation", "entry_mode", "open"),
    ("Gratuit", "entry_mode", None),
])
def test_price_terms(text, key, expected):
    assert price_terms(text)[key] == expected


def test_a_paid_event_with_a_zero_minimum_has_an_unknown_price():
    ev = make_event(source="x", source_id="1", title="Expo", start="2027-01-10T10:00:00", venue_name="Lieu",
                    price={"price_min": 0, "price_max": 2200, "is_free": False, "price_status": "paid"})
    out = validate(ev, now=NOW)[0]
    assert (out.price_status, out.price_min, out.price_max) == ("unknown", 0, 0)


# ── humour ──

def test_humour_is_not_a_concert():
    ev = make_event(source="venue_lacigale", source_id="1", title="Damien Gillard", start="2027-01-10T20:00:00", venue_name="La Cigale",
                    category_slug="concerts", description="Comédien phare du Grand Cactus, il remonte sur scène pour un one-man-show corrosif.")
    assert validate(ev, now=NOW)[0].category_slug == "spectacles"
    assert humour_state("Zed", "Son nouvel album, un groupe et des chansons pleines d'humour") == "no"
    assert humour_state("Pi Ja Ma", "Chanteuse et humoriste, elle signe un album ; le stand-up se mêle aux chansons") == "doubt"


# ── écriture ──

class Cur:
    def __init__(self, before):
        self.before, self.sql = before, []

    def execute(self, sql, params=None):
        self.sql.append(sql)

    def fetchall(self):
        return self.before

    def mogrify(self, sql, params):
        return repr(params).encode()


def test_a_collapsed_calendar_keeps_the_previous_one():
    before = [("x", "1", [datetime.now(timezone.utc) + timedelta(days=d) for d in range(1, 21)])]
    row = {"id": None, "source": "x", "source_id": "1", "days_known": "all", "sessions": None, "session_minutes": None,
           "price_from": False, "price_group": False, "price_condition": None, "entry_mode": None}
    stats = {"errors": 0, "error_list": []}
    _write_facts(Cur(before), [row], stats)
    assert stats["sessions_dropped"] == 1 and stats["errors"] == 0


def test_only_the_validated_categories_get_their_days():
    canon = member("a", sessions=[at(2), at(17)], category="ateliers")
    assert merge_facts(canon, [canon], NOW)["days_known"] == "unknown"
