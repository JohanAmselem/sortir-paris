"""Lieux aux noms proches (30/12/2026) : les mairies entre elles, le Zénith et la Grande Halle."""

from itertools import permutations

import pytest

from pipelines.venue_links import plan_links
from pipelines.venues import VenueResolver
from utils.matching import distinct_places, normalize_venue_name, place_ordinals


def lieu(vid, name, address=None, zip_code=None, lat=None, lng=None, label=None, canon=None):
    return {"id": vid, "canonical_venue_id": canon, "name": name, "address": address, "zip_code": zip_code,
            "lat": lat, "lng": lng, "normalized_name": label or normalize_venue_name(name), "website": None, "arrondissement": None}


def choix(lieux, name, address=None, zip_code=None, lat=None, lng=None):
    r = VenueResolver()
    for v in lieux:
        r._add(dict(v))
    return r._match({"venue_name": name, "venue_address": address, "venue_zip": zip_code},
                    normalize_venue_name(name), lat, lng)


MAIRIES = [
    lieu("m17", "Mairie du 17e arrondissement", "16-20 rue des Batignolles", "75017", 48.88449, 2.32183),
    lieu("m10", "Mairie du 10e arrondissement", "72 Rue du Faubourg Saint-Martin", "75010", 48.87178, 2.35738),
    lieu("m5", "Mairie du 5e arrondissement", "21 place du Panthéon", "75005", 48.84620, 2.34470),
]


@pytest.mark.parametrize("name,numbers", [
    ("Mairie du 10e arrondissement", {"10"}), ("Mairie du 6ᵉ arrondissement", {"6"}), ("Mairie du 9éme", {"9"}),
    ("Studio Bleu 20ème", {"20"}), ("Mairie du 1er arrondissement", {"1"}), ("Théâtre 71", set()), ("Mairie", set()),
])
def test_numero_d_arrondissement(name, numbers):
    assert place_ordinals(name) == numbers


def test_deux_numeros_deux_lieux():
    a, b = {"name": "Mairie du 10e arrondissement"}, {"name": "Mairie du 17e arrondissement"}
    assert distinct_places(a, b) and distinct_places(b, a)
    assert not distinct_places(a, {"name": "Mairie du 10ème"})
    assert not distinct_places(a, {"name": "Mairie"})


@pytest.mark.parametrize("ordre", list(permutations(range(3))))
def test_chaque_mairie_garde_ses_sorties_quel_que_soit_l_ordre(ordre):
    lieux = [MAIRIES[i] for i in ordre]
    assert choix(lieux, "Mairie du 10e arrondissement", "72 rue du Faubourg Saint-Martin", "75010") == "m10"
    assert choix(lieux, "Mairie du 5e arrondissement", None, "75005") == "m5"
    # une mairie jamais vue n'emprunte pas celle d'à côté
    assert choix(lieux, "Mairie du 18e arrondissement", "1 place Jules Joffrin", "75018", 48.8923, 2.3444) is None


@pytest.mark.parametrize("a_l_envers", [False, True])
def test_le_zenith_n_est_pas_la_grande_halle(a_l_envers):
    # même adresse, même point, et la Grande Halle porte l'ancien nom de comparaison du Zénith
    lieux = [
        lieu("halle", "Grand Halle de la Villette", "211 Av. Jean Jaurès", "75019", 48.89224, 2.38785, "zenith villette"),
        lieu("zenith", "Zenith de Paris La Villette", "211 avenue Jean Jaures", "75019", 48.89224, 2.38785, "zenith villette"),
    ]
    lieux = lieux[::-1] if a_l_envers else lieux
    assert choix(lieux, "Zénith Paris - La Villette", "211 avenue Jean Jaurès", "75019", 48.888952, 2.392454) == "zenith"
    assert choix(lieux, "Zénith de Paris", "211 avenue Jean Jaurès", "75019") == "zenith"
    assert choix(lieux, "Grande Halle de la Villette", "211 avenue Jean Jaurès", "75019") == "halle"


def test_un_ancien_nom_sert_encore_s_il_ne_designe_personne_d_autre():
    lieux = [lieu("p7", "7 Parnassiens-Multiciné", "98 boulevard du Montparnasse", "75014", label="sept parnassiens")]
    assert choix(lieux, "Les Sept Parnassiens", None, "75014") == "p7"


def test_meme_nom_le_code_postal_puis_la_distance_departagent():
    lieux = [lieu("stalingrad75", "Place de Stalingrad", None, "75019"), lieu("stalingrad93", "Place Stalingrad", None, "93330"),
             lieu("sdf", "Stade de France", None, "93200", 48.92568, 2.35943), lieu("stade", "Stade", "56 Boulevard Ney", "75018", 48.89878, 2.36207)]
    assert choix(lieux, "Place Stalingrad", None, "93330") == "stalingrad93"
    assert choix(lieux, "Stade", "56 Boulevard Ney", "75018", 48.89878, 2.36207) == "stade"
    assert choix(lieux, "Stade de France", None, "93200") == "sdf"


def test_le_code_postal_passe_avant_le_nom_exact():
    # vrais cas du 30/12/2026 : une fiche au nom exact mais au mauvais code postal, ou presque vide
    ga = [lieu("faux", "Grand Action", "5, rue des Écoles", "75004"), lieu("bon", "Cinéma Grand Action", "5, rue des écoles", "75005", label="grand action")]
    assert choix(ga, "Le Grand Action", "5 rue des Écoles", "75005") == "bon"
    lx = [lieu("vide", "Le Louxor Palais du Cinéma"), lieu("bon", "Le Louxor", "170 Boulevard de Magenta", "75010", 48.88355, 2.34986, "louxor palais cinema")]
    assert choix(lx, "Le Louxor - Palais du cinéma", "170 boulevard de Magenta", "75010") == "bon"
    em = [lieu("dix-septieme", "Espace Saint Michel", "3 place Saint Jean", "75017"), lieu("cinema", "Espace Saint-Michel", "7 place Saint-Michel", "75005")]
    assert choix(em, "Espace Saint-Michel", "7 place Saint-Michel", "75005") == "cinema"
    assert distinct_places({"name": "Espace Saint-Michel"}, {"name": "Fontaine Saint-Michel"})


def test_l_enrichissement_garde_le_nom_du_lieu():
    class Cur:
        params = None

        def execute(self, sql, params=None):
            if "UPDATE venues" in sql:
                self.params = params

    r, cur = VenueResolver(), Cur()
    r._add(lieu("halle", "Grande Halle de la Villette", None, "75019"))
    r._enrich(cur, "halle", {"venue_address": "211 avenue Jean Jaurès", "venue_zip": "75019"}, "zenith villette", None, None)
    assert cur.params["nn"] == "grande halle villette"


def test_le_rattachement_garde_les_mairies_separees():
    vide = {"canonical_venue_id": None, "created_at": None, "n_events": 1}
    assert plan_links([{**m, **vide} for m in MAIRIES]) == {}
    # même sans position ni code postal
    nus = [{**vide, "id": i, "name": n, "address": None, "zip_code": None, "lat": None, "lng": None}
           for i, n in (("a", "Mairie du 10e arrondissement"), ("b", "Mairie du 17e arrondissement"), ("c", "Mairie du 10ème arrondissement"))]
    assert plan_links(nus) in ({"c": "a"}, {"a": "c"})
