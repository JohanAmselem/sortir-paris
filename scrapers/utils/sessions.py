"""Séances d'une sortie (CAT-002) : tous les jours, la prochaine seulement, ou rien de sûr.

« all » ne se dit que si la source donne toutes ses séances. Une période (« du 8 octobre au
17 janvier ») n'est jamais transformée en liste de jours.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
from typing import Iterable, List, Optional, Tuple

DAYS_KNOWN = ("all", "next", "unknown")
MAX_SESSIONS = 400
# Une source qui change de présentation perd ses jours d'un coup : on garde alors les anciens.
DROP_MIN_PREVIOUS = 6
DROP_SHARE = 0.5


def _utc(value) -> Optional[datetime]:
    if value is None or value == "":
        return None
    dt = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return dt.astimezone(timezone.utc) if dt.tzinfo else None


def pack_sessions(sessions: Iterable[Tuple[object, object]]) -> Tuple[List[str], Optional[int]]:
    """[(début, fin)] → (débuts ISO UTC triés, sans doublon ; durée la plus courante en minutes)."""
    starts, lengths = set(), Counter()
    for begin, end in sessions or []:
        b, e = _utc(begin), _utc(end)
        if b is None:
            continue
        starts.add(b)
        if e is not None and e > b:
            lengths[int((e - b).total_seconds() // 60)] += 1
    minutes = lengths.most_common(1)[0][0] if lengths else None
    return [s.isoformat() for s in sorted(starts)][:MAX_SESSIONS], minutes


def sessions_dropped(before: Iterable, after: Iterable, now: Optional[datetime] = None) -> bool:
    """Les séances à venir ont chuté de plus de moitié depuis la lecture d'avant."""
    now = now or datetime.now(timezone.utc)

    def upcoming(xs):
        return sum(1 for x in xs or [] if (_utc(x) or now) > now)

    old = upcoming(before)
    return old >= DROP_MIN_PREVIOUS and upcoming(after) < old * DROP_SHARE
