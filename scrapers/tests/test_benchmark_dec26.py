"""Défauts relevés par le benchmark du 23/12/2026 : mauvaise salle, balises, catégories, séances."""
from datetime import datetime, timezone

import pytest

from pipelines.venue_links import plan_links
from pipelines.venues import VenueResolver
from spiders.paris_opendata import parse_record
from utils.descriptions import clean_description, strip_markdown
from utils.matching import addresses_conflict, distinct_places
from utils.normalize import title_category_override


def v(name, address=None, **k):
    return {"name": name, "address": address, **k}


@pytest.mark.parametrize("a,b", [
    (v("Le Paris Montparnasse", "43 avenue du Maine"), v("Gaîté Montparnasse", "26 Rue de la Gaité")),
    (v("Le Paris Montparnasse", "43 avenue du Maine"), v("Club Montparnasse", "92 bis rue du Bld Montparnasse")),
    (v("Théâtre Montparnasse", "31 rue de la Gaîté"), v("Gaîté Montparnasse", "26 Rue de la Gaité")),
    (v("Théâtre de Poche - Montparnasse", "75 boulevard du Montparnasse"), v("Ugc Montparnasse", "83 Boulevard du Montparnasse")),
    (v("La Manufacture des Abbesses", "7 rue Véron"), v("Théâtre de la Ville - Abbesses", "31 rue des Abbesses")),
    (v("Rex Club", "5 Boulevard Poissonnière"), v("LE GRAND REX", "1 boulevard Poissonière")),
    (v("Théâtre Paris-Villette", "211 avenue Jean Jaurès"), v("Grand Halle de la Villette", "211 Av. Jean Jaurès")),
    (v("Comédie des Champs-Elysées", "15 AVENUE MONTAIGNE"), v("Théâtre des Champs-Élysées", "15 avenue Montaigne")),
])
def test_distinct(a, b):
    assert distinct_places(a, b) and distinct_places(b, a)


@pytest.mark.parametrize("a,b", [
    (v("Théâtre de la Gaité Montparnasse", "26, rue de la Gaité"), v("Gaîté Montparnasse", "26 Rue de la Gaité")),
    (v("38Riv", "38, rue de rivoli"), v("38 RIV - Jazz Club & Bar", "38, rue de Rivoli")),
    (v("La Belleviloise", "21 rue Boyer"), v("La Bellevilloise", "19-21 rue Boyer")),
    (v("Stade Roland-Garros", "Avenue Gordon Bennett - porte 36"), v("Stade de Roland Garros", "1 place de la porte d'Auteuil")),
    (v("GRAND REX", "1, boulevard Poissonnière"), v("LE GRAND REX", "1 boulevard Poissonière")),
    (v("L'Olympia Theater", "28, BD DES CAPUCINES"), v("L'OLYMPIA", "28, BVD DES CAPUCINES")),
    (v("Théâtre X", None), v("Théâtre X et Compagnie", "3 rue Y")),
])
def test_same(a, b):
    assert not distinct_places(a, b)


def test_addresses():
    assert addresses_conflict("43 avenue du Maine", "26 rue de la Gaîté") == "street"
    assert addresses_conflict("31 rue de la Gaîté", "26, Rue de la Gaité, 75014 Paris") == "number"
    assert addresses_conflict(None, "26 rue de la Gaîté") is None
    assert addresses_conflict("Montparnasse", "26 rue de la Gaîté") is None


def test_resolver_ne_prend_pas_la_salle_voisine():
    r = VenueResolver()
    for i, (name, nn, addr, canon) in enumerate([
        ("Gaîté Montparnasse", "gaite montparnasse", "26 Rue de la Gaité", None),
        ("Club Montparnasse", "montparnasse", "92 bis rue du Bld Montparnasse", "v0"),
    ]):
        r._add({"id": f"v{i}", "canonical_venue_id": canon, "lat": 48.83906, "lng": 2.32304, "name": name,
                "normalized_name": nn, "address": addr, "zip_code": "75014", "website": None, "arrondissement": "14e"})
    ev = {"venue_name": "Le Paris Montparnasse", "venue_address": "43 avenue du Maine", "venue_zip": "75014"}
    assert r._match(ev, "montparnasse", 48.8392, 2.3231) is None
    ev = {"venue_name": "Théâtre de la Gaîté Montparnasse", "venue_address": "26 rue de la Gaîté", "venue_zip": "75014"}
    assert r._match(ev, "theatre gaite montparnasse", 48.83906, 2.32304) == "v0"


def test_plan_links_garde_les_theatres_separes():
    base = {"zip_code": "75014", "canonical_venue_id": None, "created_at": None}
    links = plan_links([
        {**base, "id": "a", "name": "Gaîté Montparnasse", "address": "26 rue de la Gaîté", "lat": 48.83906, "lng": 2.32304, "n_events": 60},
        {**base, "id": "b", "name": "Théâtre Montparnasse", "address": "31 rue de la Gaîté", "lat": 48.8391, "lng": 2.3231, "n_events": 3},
        {**base, "id": "c", "name": "Théâtre de la Gaîté Montparnasse", "address": "26, rue de la Gaité", "lat": 48.83907, "lng": 2.32305, "n_events": 6},
    ])
    assert links == {"c": "a"}


@pytest.mark.parametrize("raw,out", [
    ("### **Découvrez l’équitation à votre rythme !** Envie de monter **à utiliser librement** ?", "Découvrez l’équitation à votre rythme ! Envie de monter à utiliser librement ?"),
    ("Voir [la billetterie](https://exemple.fr/a_b) ou *sur place*", "Voir la billetterie ou sur place"),
    ("Tarif 5 * 3 = 15, n° #12 et snake_case_ok", "Tarif 5 * 3 = 15, n° #12 et snake_case_ok"),
    ("[Complet] à 20 h", "[Complet] à 20 h"),
    (r"1\. Échauffement", "1. Échauffement"),
    (None, None),
])
def test_markdown(raw, out):
    assert strip_markdown(raw) == out


def test_description_sans_changement():
    assert clean_description("Un texte simple, assez long pour rester tel quel.") == "Un texte simple, assez long pour rester tel quel."


@pytest.mark.parametrize("title,cat,out", [
    ("Cinéma des petits", "expos", "cinema"),
    ("Spectacle : Planète", "expos", "spectacles"),
    ("Cinéma, Exposition, Concert : Slava - L'archet de la liberté", "expos", None),
    ("Les Dents de la Mer, l'exposition événement à la Cinémathèque française", "expos", None),
    ("Cinéma des petits", "ateliers", None),
])
def test_categorie(title, cat, out):
    assert title_category_override(title, cat) == out


def _rec(occ, **k):
    return {"id": 113743, "title": "Cinéma des petits", "qfap_tags": "Expo;Enfants", "occurrences": occ, "price_type": "gratuit", **k}


def test_prochaine_seance_et_pas_une_periode():
    now = datetime(2026, 12, 1, tzinfo=timezone.utc)
    occ = ";".join(f"2026-12-{d:02d}T10:30:00+02:00_2026-12-{d:02d}T11:15:00+02:00" for d in (5, 12, 19, 26))
    ev = parse_record(_rec(occ), now=now)
    assert ev["category_slug"] == "cinema"
    assert ev["start_date"][:10] == "2026-12-05" and ev["end_date"][:10] == "2026-12-05"


def test_une_vraie_expo_reste_une_periode():
    now = datetime(2026, 12, 1, tzinfo=timezone.utc)
    occ = ";".join(f"2026-12-{d:02d}T10:00:00+02:00_2026-12-{d:02d}T18:00:00+02:00" for d in range(5, 27))
    ev = parse_record(_rec(occ, title="Regards sur la ville"), now=now)
    assert ev["category_slug"] == "expos" and ev["end_date"][:10] == "2026-12-26"


@pytest.mark.parametrize("text,status,cents", [
    ("Durée : 2h Plein tarif : 10 € + billet Tarif réduit : 8 €", "paid", 1000),
    ("Une participation de 10 euros sera à régler", "paid", 1000),
    ("Price / prix : 12,50 €", "paid", 1250),
    ("Tarif exceptionnel de 3€ pour les Séniors !", "unknown", 0),
    ("un tarif préférentiel de 22,90€ est proposé", "unknown", 0),
    ("Entrée gratuite sur réservation. La billetterie ouvrira le 13", "free", 0),
    ("Entrée gratuite pour les enfants de moins de 3 ans.", "unknown", 0),
    ("Cours d'essai gratuit : abonnement à l'année", "unknown", 0),
    (None, "unknown", 0),
])
def test_prix_dans_le_texte(text, status, cents):
    from utils.normalize import price_from_text

    p = price_from_text(text)
    assert (p["price_status"], p["price_max"]) == (status, cents)


def test_controle_vedettes():
    from tools.controle_vedettes import problems, venue_on_page

    html = "<p>Le Paris Montparnasse, 43 avenue du Maine</p>" + "x " * 3000
    assert not venue_on_page("Gaîté Montparnasse", "26 rue de la Gaîté", html)
    assert venue_on_page("Le Paris Montparnasse", None, html)
    assert venue_on_page("Le Bar du Maine", "43 av. du Maine", html)
    row = {"venue": "Gaîté Montparnasse", "address": "26 rue de la Gaîté", "price_status": "paid", "description": "**ok** et *bien*"}
    assert problems(row, (200, html)) == ["la source ne cite pas « Gaîté Montparnasse »", "balises dans le texte"]
    assert problems({**row, "description": None}, (404, "")) == ["page de la source disparue (404)"]
