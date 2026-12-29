import { describe, expect, it } from 'vitest'
import {
  formatCountdown,
  formatFullWhen,
  formatMonthChip,
  formatShortDay,
  nextMonthKeys,
  parisMonthKey,
  formatTime,
  formatWhen,
  getDateWindow,
  getWindow,
  isDeepNight,
  overlapsWindow,
  parisDate,
  parisNightDay,
  parisWeekStart,
  resolveWindow,
  urgencyBadge,
} from './paris-time'

// Wednesday 7 Oct 2026, 15:00 Paris (CEST, UTC+2) = 13:00Z
const WED_AFTERNOON = new Date('2026-10-07T13:00:00Z')

describe('parisDate', () => {
  it('converts Paris wall-clock to UTC in summer and winter', () => {
    expect(parisDate(2026, 10, 7, 20).toISOString()).toBe('2026-10-07T18:00:00.000Z')
    expect(parisDate(2026, 12, 7, 20).toISOString()).toBe('2026-12-07T19:00:00.000Z')
  })
  it('normalises day overflow', () => {
    expect(parisDate(2026, 10, 32, 12).toISOString()).toBe('2026-11-01T11:00:00.000Z')
  })
})

describe('parisNightDay', () => {
  it('keeps 01:30 on the previous evening', () => {
    // Saturday 10 Oct 01:30 Paris → still Friday night
    const d = parisNightDay(new Date('2026-10-09T23:30:00Z'))
    expect(d).toMatchObject({ day: 9, weekday: 5 })
  })
})

describe('getWindow', () => {
  it('tonight = 17:00 → 04:00 Paris when asked in the afternoon', () => {
    const w = getWindow('tonight', WED_AFTERNOON)
    expect(w.start.toISOString()).toBe('2026-10-07T15:00:00.000Z')
    expect(w.end.toISOString()).toBe('2026-10-08T02:00:00.000Z')
  })

  it('tonight at 01:00 is still the current night, not the whole next day', () => {
    const at1am = new Date('2026-10-07T23:00:00Z') // Thu 8 Oct 01:00 Paris
    const w = getWindow('tonight', at1am)
    expect(w.start.toISOString()).toBe(at1am.toISOString())
    expect(w.end.toISOString()).toBe('2026-10-08T02:00:00.000Z') // 04:00 Paris
  })

  it('weekend on a Wednesday = Friday 18:00 → Monday 04:00', () => {
    const w = getWindow('weekend', WED_AFTERNOON)
    expect(w.start.toISOString()).toBe('2026-10-09T16:00:00.000Z')
    expect(w.end.toISOString()).toBe('2026-10-12T02:00:00.000Z')
  })

  it('weekend on a Sunday is the current weekend, not the next one', () => {
    const sunday = new Date('2026-10-11T10:00:00Z')
    const w = getWindow('weekend', sunday)
    expect(w.start.toISOString()).toBe(sunday.toISOString())
    expect(w.end.toISOString()).toBe('2026-10-12T02:00:00.000Z')
  })

  it('weekend at Saturday 01:30 still covers the Friday night', () => {
    const satNight = new Date('2026-10-09T23:30:00Z')
    const w = getWindow('weekend', satNight)
    expect(w.start.toISOString()).toBe(satNight.toISOString())
    expect(w.end.toISOString()).toBe('2026-10-12T02:00:00.000Z')
  })

  it('handles the DST change (Sunday 25 Oct 2026)', () => {
    const fri = new Date('2026-10-23T10:00:00Z')
    const w = getWindow('weekend', fri)
    expect(w.start.toISOString()).toBe('2026-10-23T16:00:00.000Z') // 18:00 CEST
    expect(w.end.toISOString()).toBe('2026-10-26T03:00:00.000Z') // 04:00 CET
  })

  it('tomorrow starts at 06:00 Paris the next day', () => {
    const w = getWindow('tomorrow', WED_AFTERNOON)
    expect(w.start.toISOString()).toBe('2026-10-08T04:00:00.000Z')
  })
})

describe('resolveWindow', () => {
  it('accepts legacy and french values', () => {
    expect(resolveWindow('today', WED_AFTERNOON)?.key).toBe('today')
    expect(resolveWindow('ce-soir', WED_AFTERNOON)?.key).toBe('tonight')
    expect(resolveWindow('week-end', WED_AFTERNOON)?.key).toBe('weekend')
    expect(resolveWindow('2026-10-20', WED_AFTERNOON)?.key).toBe('date')
    expect(resolveWindow('nimporte', WED_AFTERNOON)).toBeNull()
  })
  it('rejects past dates and invalid dates', () => {
    expect(getDateWindow('2026-10-01', WED_AFTERNOON)).toBeNull()
    expect(getDateWindow('2026-13-01', WED_AFTERNOON)).toBeNull()
  })
})

describe('overlapsWindow', () => {
  const tonight = getWindow('tonight', WED_AFTERNOON)
  it('includes a concert at 20:30', () => {
    expect(overlapsWindow({ startDate: parisDate(2026, 10, 7, 20, 30) }, tonight, WED_AFTERNOON)).toBe(true)
  })
  it('excludes a 13:00 workshop from tonight', () => {
    expect(overlapsWindow({ startDate: parisDate(2026, 10, 7, 13) }, tonight, WED_AFTERNOON)).toBe(false)
  })
  it('weekend does not include friday daytime one-offs', () => {
    const w = getWindow('weekend', WED_AFTERNOON)
    const fridayNoon = { startDate: parisDate(2026, 10, 9, 12, 30), endDate: parisDate(2026, 10, 9, 19) }
    expect(overlapsWindow(fridayNoon, w, WED_AFTERNOON)).toBe(false)
    expect(overlapsWindow({ startDate: parisDate(2026, 10, 9, 20) }, w, WED_AFTERNOON)).toBe(true)
  })

  it('tonight includes a concert that started 20 minutes ago', () => {
    const at2130 = parisDate(2026, 10, 7, 21, 30)
    const w = getWindow('tonight', at2130)
    expect(overlapsWindow({ startDate: parisDate(2026, 10, 7, 21, 10) }, w, at2130)).toBe(true)
  })

  it('excludes a running exhibition from tonight but keeps it for the weekend', () => {
    const expo = { startDate: parisDate(2026, 9, 1, 10), endDate: parisDate(2026, 12, 1, 18) }
    expect(overlapsWindow(expo, tonight, WED_AFTERNOON)).toBe(false)
    expect(overlapsWindow(expo, getWindow('weekend', WED_AFTERNOON), WED_AFTERNOON)).toBe(true)
  })
})

describe('formatting', () => {
  it('formats times the french way in Paris time', () => {
    expect(formatTime(new Date('2026-10-07T18:30:00Z'))).toBe('20h30')
    expect(formatTime(new Date('2026-12-07T19:00:00Z'))).toBe('20h')
  })

  it('formatWhen gives a decision-friendly label', () => {
    expect(formatWhen({ startDate: parisDate(2026, 10, 7, 20, 30) }, WED_AFTERNOON)).toBe('Ce soir · 20h30')
    expect(formatWhen({ startDate: parisDate(2026, 10, 8, 19) }, WED_AFTERNOON)).toBe('Demain · 19h')
    expect(formatWhen({ startDate: parisDate(2026, 10, 10, 21) }, WED_AFTERNOON)).toBe('Samedi · 21h')
    expect(formatWhen({ startDate: parisDate(2026, 10, 8, 12), timeKnown: false }, WED_AFTERNOON)).toBe('Demain')
    expect(
      formatWhen({ startDate: parisDate(2026, 9, 1, 10), endDate: parisDate(2026, 11, 12, 18) }, WED_AFTERNOON)
    ).toBe("En cours · jusqu'au 12 nov.")
    expect(
      formatWhen({ startDate: parisDate(2026, 9, 1, 10), endDate: parisDate(2026, 10, 9, 18) }, WED_AFTERNOON)
    ).toMatch(/^Plus que 2 jours/)
  })

  it('urgencyBadge', () => {
    expect(urgencyBadge({ startDate: new Date(WED_AFTERNOON.getTime() + 45 * 60_000) }, WED_AFTERNOON)).toBe('Dans 45 min')
    expect(urgencyBadge({ startDate: parisDate(2026, 10, 9, 20) }, WED_AFTERNOON)).toBeNull()
  })

  it('formatFullWhen says when the time is unknown', () => {
    const r = formatFullWhen({ startDate: parisDate(2026, 10, 9, 12), timeKnown: false }, WED_AFTERNOON)
    expect(r.primary).toBe('Vendredi 9 octobre')
    expect(r.secondary).toBe('Horaire non communiqué')
  })

  it('parisWeekStart returns the Monday', () => {
    expect(parisWeekStart(WED_AFTERNOON)).toBe('2026-10-05')
    expect(parisWeekStart(new Date('2026-10-11T21:30:00Z'))).toBe('2026-10-05') // Sun 23:30
  })
})

describe('next3h window', () => {
  it('runs from now to now + 3 h, without long runs', () => {
    const w = getWindow('next3h', WED_AFTERNOON)
    expect(w.start.toISOString()).toBe('2026-10-07T13:00:00.000Z')
    expect(w.end.toISOString()).toBe('2026-10-07T16:00:00.000Z')
    expect(w.includeOngoing).toBe(false)
  })
  it('is reachable from the URL value and its alias', () => {
    expect(resolveWindow('next3h', WED_AFTERNOON)?.key).toBe('next3h')
    expect(resolveWindow('3h', WED_AFTERNOON)?.key).toBe('next3h')
  })
  it('keeps a concert started 30 min ago, not an exhibition nor a later event', () => {
    const w = getWindow('next3h', WED_AFTERNOON)
    const concert = { startDate: '2026-10-07T12:30:00Z', endDate: null }
    const expo = { startDate: '2026-09-01T08:00:00Z', endDate: '2026-12-01T18:00:00Z' }
    const later = { startDate: '2026-10-07T17:00:00Z', endDate: null }
    expect(overlapsWindow(concert, w, WED_AFTERNOON)).toBe(true)
    expect(overlapsWindow(expo, w, WED_AFTERNOON)).toBe(false)
    expect(overlapsWindow(later, w, WED_AFTERNOON)).toBe(false)
  })
})

describe('agenda : mois, plages, année', () => {
  // Lundi 23 novembre 2026, 21 h à Paris.
  const NOW = new Date('2026-11-23T20:00:00Z')

  it('fenêtre de mois calendaire, jamais avant maintenant', () => {
    const w = resolveWindow('2027-03', NOW)!
    expect(w.key).toBe('calendar-month')
    expect(w.start.toISOString()).toBe('2027-03-01T03:00:00.000Z')
    expect(w.end.toISOString()).toBe('2027-04-01T02:00:00.000Z')
    expect(w.label).toBe('mars 2027')
    const cur = resolveWindow('2026-11', NOW)!
    expect(cur.start).toEqual(NOW)
    expect(resolveWindow('2026-10', NOW)).toBeNull()
    expect(resolveWindow('2030-01', NOW)).toBeNull()
  })

  it('plage de jours inclusive', () => {
    const w = resolveWindow('2026-12-24..2026-12-25', NOW)!
    expect(w.key).toBe('range')
    expect(w.start.toISOString()).toBe('2026-12-24T05:00:00.000Z')
    expect(w.end.toISOString()).toBe('2026-12-26T03:00:00.000Z')
    expect(resolveWindow('2026-12-25..2026-12-24', NOW)).toBeNull()
  })

  it("affiche l'année quand ce n'est pas l'année en cours", () => {
    expect(formatShortDay(new Date('2026-12-05T19:00:00Z'), NOW)).toBe('5 déc.')
    expect(formatShortDay(new Date('2027-02-14T19:00:00Z'), NOW)).toBe('14 févr. 2027')
    expect(formatWhen({ startDate: '2027-11-20T19:00:00Z' }, NOW)).toBe('Sam. 20 nov. 2027 · 20h')
    expect(formatWhen({ startDate: '2026-12-05T19:00:00Z' }, NOW)).toBe('Sam. 5 déc. · 20h')
  })

  it('mois et compte à rebours', () => {
    expect(nextMonthKeys(3, NOW)).toEqual(['2026-11', '2026-12', '2027-01'])
    expect(formatMonthChip('2026-12', NOW)).toBe('Déc.')
    expect(formatMonthChip('2027-01', NOW)).toBe('Janv. 27')
    expect(parisMonthKey(new Date('2027-03-31T23:30:00Z'))).toBe('2027-03')
    expect(formatCountdown(new Date('2027-03-04T19:00:00Z'), NOW)).toBe('dans 101 jours')
    expect(formatCountdown(new Date('2026-11-24T19:00:00Z'), NOW)).toBeNull()
    expect(formatCountdown(new Date('2027-11-20T19:00:00Z'), NOW)).toBe('dans 12 mois')
  })
})

describe('fenêtres qui finissent avec la nuit', () => {
  it('à 3 h 30, « ce soir » est la soirée qui vient', () => {
    const at330 = new Date('2026-11-24T02:30:00Z') // mardi 03:30 Paris
    const w = getWindow('tonight', at330)
    expect(w.start.toISOString()).toBe('2026-11-24T16:00:00.000Z') // mardi 17:00
    expect(w.end.toISOString()).toBe('2026-11-25T03:00:00.000Z')
  })
  it('lundi 3 h 30, « ce week-end » est le suivant', () => {
    const mon = new Date('2026-11-23T02:30:00Z')
    const w = getWindow('weekend', mon)
    expect(w.start.toISOString()).toBe('2026-11-27T17:00:00.000Z') // vendredi 18:00
  })
  it('à 1 h, « ce soir » reste la nuit en cours', () => {
    const at1 = new Date('2026-11-24T00:00:00Z')
    expect(getWindow('tonight', at1).end.toISOString()).toBe('2026-11-24T03:00:00.000Z')
  })
})

describe('après minuit (SOR-002)', () => {
  const at = new Date('2026-12-28T23:30:00Z') // mardi 29, 0 h 30 à Paris
  it('« cette nuit » finit au petit matin, « ce soir » est celui du mardi', () => {
    expect(isDeepNight(at)).toBe(true)
    expect(isDeepNight(new Date('2026-12-29T03:00:00Z'))).toBe(false)
    expect(getWindow('night', at)).toMatchObject({ start: at, end: new Date('2026-12-29T05:00:00Z') })
    expect(getWindow('evening', at)).toMatchObject({ start: new Date('2026-12-29T16:00:00Z'), end: new Date('2026-12-30T03:00:00Z') })
    expect(getWindow('night', at).end < getWindow('evening', at).start).toBe(true)
  })
  it('une sortie en cours dit jusqu’à quand', () => {
    expect(formatWhen({ startDate: '2026-12-28T20:00:00Z', endDate: '2026-12-29T00:00:00Z' }, at)).toBe("Jusqu'à 1h")
    expect(formatWhen({ startDate: '2026-12-28T20:00:00Z', endDate: '2026-12-29T00:00:00Z' }, new Date('2026-12-28T21:00:00Z'))).not.toMatch(/^Jusqu/)
  })
})
