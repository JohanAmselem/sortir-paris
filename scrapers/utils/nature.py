"""Nature d'une fiche (CAT-003) : ce qu'on achète ou ce qu'on fait vraiment.

Seules « sortie » et « lieu » entrent dans Ce soir, Notre choix et Trois idées. Le reste garde sa
page et sa place dans la recherche. Au moindre doute : « sortie ».
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Optional

from utils.normalize import _fold

NATURES = ("sortie", "lieu", "cours", "pass", "bon_cadeau", "repas")
PICKABLE = ("sortie", "lieu")

_GIFT = re.compile(r"\b(bons?|cartes?|cheques?|coffrets?|billets?)[ -]cadeaux?\b|\boffrir un bon\b")
_PASS = re.compile(
    r"^[^a-z0-9]*(pass|abonnements?|adhesions?|forfaits?|carnets? de (\d+|cours|seances|places|tickets|entrees))\b"
    r"|\bpass (\d|annuel|saison|semaine|week|intégral|integral|festival|famille|duo|solo|illimite|decouverte)"
    r"|\b(adhesion|abonnement) (annuel|a l'annee|20\d\d)|\bcarte (annuelle|de membre|\d+ (seances|entrees|cours))\b"
)
# « Travaux du Cours Florent », « cours de Vincennes », « au cours de » ne sont pas des cours.
_NOT_CLASS = re.compile(r"\b(au|en) cours\b|\bcours (florent|simon|de vincennes|la reine|albert|saint|d'honneur)\b|\bcour\b")
_CLASS = re.compile(
    r"^[^a-z0-9]*(cours|stages?|formations?|cycles? d|entrainements?)\b|\bcycle \d+ cours\b"
    r"|\b(cours|stages?) (de|d'|du|particuliers?|collectifs?|hebdo\w*|pour|en ligne|a l'annee|d’essai|adultes?|enfants?)\b"
)
# « Initiation à l'astronomie », un soir : une sortie. La même, chaque semaine : un cours.
_CLASS_IF_REPEATED = re.compile(r"^[^a-z0-9]*(initiations?|ateliers?|masterclass(es)?)\b")
_MEAL = re.compile(r"\b(dejeuners?|diners?|brunchs?|buffet|petits?[- ]dejeuners?|menu (de|du|special|saint)|tea time|afternoon tea)\b")
# « Diner de famille » est une pièce : au théâtre ou au concert, il faut les mots du restaurant.
_MEAL_SURE = re.compile(r"\b(pour \d+ personnes?|buffet|menu (de|du|special|saint)|a volonte|repas compris|brunch (du|de) )")
_MEAL_CATEGORIES = (None, "", "soirees", "ateliers", "visites", "festivals")
# Un repas avec un spectacle reste une sortie.
_SHOW = re.compile(
    r"\b(spectacles?|concerts?|jazz|cabaret|revue|magie|magic\w*|theatre|show|quiz|blind|enquetes?|murder|croisieres?|conference|"
    r"visite|visites|live|dj|soiree|musical|musicaux|musique|litteraires?|ludiques?|comedy|chagall|reveillon|bal|karaoke|humour|improvisation|cinema|projection|noir)\b"
)
_ESCAPE = re.compile(r"\b(escape games?|jeux? d'evasion)\b")
_PLACE_DAYS = 300


def nature_of(title: Optional[str], category: Optional[str] = None, *, start: Optional[datetime] = None,
              end: Optional[datetime] = None, sessions: int = 0, venue: Optional[str] = None) -> str:
    t = _fold(title).replace("’", "'")
    if not t:
        return "sortie"
    if _GIFT.search(t):
        return "bon_cadeau"
    if _PASS.search(t):
        return "pass"
    if _CLASS.search(t) and not _NOT_CLASS.search(t):
        return "cours"
    span = (end - start).days if start and end else 0
    # Un atelier qui revient toutes les semaines est un cours ; une séance unique reste une sortie.
    if category in ("ateliers", "danse", "sport", "conferences") and _CLASS_IF_REPEATED.search(t) and (span > 60 or sessions > 8):
        return "cours"
    if _MEAL.search(t) and not _SHOW.search(t) and (category in _MEAL_CATEGORIES or _MEAL_SURE.search(t)):
        return "repas"
    if _ESCAPE.search(t) and span > 30:
        return "lieu"
    if category in ("expos", "visites") and (span > _PLACE_DAYS or (venue and span > 60 and _fold(venue) == t)):
        return "lieu"
    return "sortie"
