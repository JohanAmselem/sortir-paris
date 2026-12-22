"""La Cinémathèque française: real pages fetched 2026-12-22 (trimmed), after the site
rebuild of October 2026: calendar days, one séance page, the price grid."""
from __future__ import annotations

from datetime import date

from spiders.cinematheque import (
    build_event,
    fetch_events,
    parse_calendar,
    parse_seance_page,
    parse_tarifs,
)
from tests.conftest import load_fixture
from tests.helpers import assert_valid_event

TODAY = date(2026, 12, 22)


def _tarifs():
    return parse_tarifs(load_fixture("cinematheque_infos_pratiques.html"))


def _seances(today=TODAY):
    return parse_calendar(load_fixture("cinematheque_calendrier.html"), today)


def _by_id(items, sid):
    return next(s for s in items if s["id"] == sid)


def test_price_grid_public_tiers_only():
    t = _tarifs()
    # Tarif A: plein 8 €, réduit 6,50 €, handicap / 18-25 / -18 : 4 € (cards excluded)
    assert (t["A"]["price_min"], t["A"]["price_max"]) == (400, 800)
    assert (t["B"]["price_min"], t["B"]["price_max"]) == (500, 1000)
    assert set(t) == {"A", "B", "C", "D"}


def test_calendar_skips_past_days_and_reads_times():
    all_days, upcoming = _seances(today=None), _seances()
    assert len(all_days) > len(upcoming) > 25
    assert all(s["start"].date() >= TODAY for s in upcoming)
    s = _by_id(upcoming, "46172")
    assert s["start"].isoformat() == "2026-12-24T16:00:00"
    assert s["room"] == "HL"
    assert s["cycle"] == "Nos 90 ans en 180 films (Partie 2)"
    assert s["rems"] == ["Séance présentée par Mathilde Brustolin"]
    assert s["films"] == [{"title": "Lost in Translation", "real": "Sofia Coppola, 2003"}]


def test_calendar_ignores_museum_and_library_hours():
    # days also list "Musée Méliès 12h-19h", "La Bibliothèque du film": not séances
    assert all("/seance/" in s["url"] for s in _seances(today=None))


def test_screening_event_tarif_a_by_default():
    ev = build_event(_by_id(_seances(), "46172"), _tarifs())
    assert_valid_event(ev)
    assert (ev["source"], ev["source_id"]) == ("cinematheque", "46172")
    assert ev["title"] == "Lost in Translation"
    assert ev["start_date"] == "2026-12-24T15:00:00+00:00"  # 16:00 Paris (CET)
    assert ev["time_known"] is True
    assert ev["category_slug"] == "cinema"
    assert (ev["price_min"], ev["price_max"], ev["price_status"]) == (400, 800, "paid")
    assert ev["venue_name"] == "La Cinémathèque française"
    assert ev["venue_address"] == "51 rue de Bercy" and ev["venue_zip"] == "75012"
    assert ev["source_url"] == "https://www.cinematheque.fr/seance/46172"
    assert "Sofia Coppola" in ev["description"]


def test_seance_page_enrichment_and_masterclass_price_not_guessed():
    s = _by_id(_seances(), "46316")
    assert s["items"] and "leçon de cinéma" in s["items"][0]
    detail = parse_seance_page(load_fixture("cinematheque_seance_46316.html"))
    assert detail["image"].startswith("https://www.cinematheque.fr/storage/")
    assert detail["room"] == "Salle Henri Langlois"
    ev = build_event(s, _tarifs(), detail)
    assert_valid_event(ev)
    assert ev["title"] == "Forty Shades of Blue"
    assert ev["end_date"] == "2027-01-23T16:50:00+00:00"  # 14h30 → 17h50 Paris
    assert ev["image_url"] == detail["image"]
    assert "Memphis" in ev["description"]
    assert "Salle Henri Langlois" in ev["tags_raw"]
    # tarif B, C or D: the site no longer says which one
    assert ev["price_status"] == "unknown"


def test_non_screening_categories_and_prices():
    t, seances = _tarifs(), _seances()
    visit = build_event(_by_id(seances, "46588"), t)
    assert visit["category_slug"] == "visites"
    assert visit["price_status"] == "unknown"  # visits have their own prices: never guessed
    workshop = build_event(_by_id(seances, "45956"), t)
    assert workshop["category_slug"] == "ateliers"
    assert workshop["title"] == "Atelier Premiers pas dans l'animation (3-6 ans)"


def test_cancelled_and_private_screenings():
    seances = _seances()
    assert build_event(_by_id(seances, "46164"), _tarifs())["event_status"] == "cancelled"
    assert build_event(_by_id(seances, "46313"), _tarifs()) is None  # "réservée aux Libre Pass"


def test_unknown_price_without_grid():
    assert build_event(_by_id(_seances(), "46172"), {})["price_status"] == "unknown"


def test_old_page_layout_or_empty_page_yields_nothing():
    assert parse_calendar("", TODAY) == []
    assert parse_calendar('<div class="day"><a class="show" href="seance/1.html">x</a></div>', TODAY) == []


def test_urls_of_the_rebuilt_site(monkeypatch):
    asked = []

    class Resp:
        status_code, text = 200, "User-agent: *\nDisallow:\n"

    class Client:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return None

        def get(self, url):
            return Resp()

        def get_text(self, url):
            asked.append(url)
            return None

    monkeypatch.setattr("spiders.cinematheque.PoliteClient", Client)
    assert list(fetch_events(months=2)) == []
    assert asked[0].endswith("/informations-pratiques")
    assert len(asked) == 3 and not any(u.endswith(".html") for u in asked)
