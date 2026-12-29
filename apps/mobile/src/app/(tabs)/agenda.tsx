/**
 * Onglet « Agenda » : la réponse aux dates lointaines (décision du 23/11/2026),
 * simplifié le 22/12/2026 pour voir des sorties dès le milieu de l'écran.
 *   - une seule recherche, qui comprend « samedi », « en mars », « 14 février » ;
 *   - une seule ligne : Quand (mois et jours, avec leur nombre) · Quoi · Filtres ;
 *   - la liste commence par ce qui vient ; ce qui est déjà à l'affiche est replié ;
 *   - le cinéma à part (ses séances noieraient le reste), à un geste ;
 *   - les artistes après les sorties, sauf si on a tapé exactement leur nom ;
 *   - groupée par jour, année écrite, sans limite de pages (curseur).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, SectionList, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import * as Haptics from 'expo-haptics'
import { ChevronDown, Clapperboard, LocateFixed, Search, SlidersHorizontal, X } from 'lucide-react-native'
import { ARRONDISSEMENTS, CATEGORIES, CATEGORY_BY_SLUG, agendaState, countLabel, understoodChips, formatLongDay, formatMonthLong, formatShortDay, isLongRun, parisISODate, type AgendaResponse, type CardEvent } from '@/shared'
import { api, errorMessage } from '@/lib/api'
import { useAgenda } from '@/lib/queries'
import { locate, locateMessage, type Coords } from '@/lib/location'
import { showToast } from '@/lib/toast'
import { track } from '@/lib/analytics'
import { EventCard } from '@/components/EventCard'
import { ArtistFollowButton } from '@/components/event/ArtistFollow'
import { Button, Chip, EmptyState, ErrorState, RowSkeleton, T } from '@/components/ui'
import { colors, fonts, GUTTER, HIT, radius, type } from '@/theme'

// ── État des filtres ⇄ paramètres d'URL (même schéma que le site) ─────────

interface Filters {
  q: string
  when: string | null
  cats: string[]
  /** 'free', ou le prix maximum en euros (« 20 »). */
  price: string | null
  arr: string[]
  zone: 'paris' | 'banlieue' | null
  near: Coords | null
  /** « En famille » (tuile de l'accueil, ou filtre). */
  family: boolean
  /** Texte cherché tel quel (sans lire de date dedans). */
  raw: boolean
  /** Liste « déjà à l'affiche » (expos, saisons) au lieu de la liste par date. */
  affiche: boolean
  /** Critères lus dans une phrase, sans bouton à eux : heure, station, genre… (mêmes noms que l'adresse du site). */
  extra: Partial<Record<(typeof EXTRA)[number] | 'mood', string>>
}

const EXTRA = ['hour', 'pres', 'topic', 'genre'] as const

const EMPTY: Filters = { q: '', when: null, cats: [], price: null, arr: [], zone: null, near: null, family: false, raw: false, affiche: false, extra: {} }

function fromParams(p: string | undefined): Filters {
  const sp = new URLSearchParams(p ?? '')
  const csv = (k: string) => (sp.get(k) ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const mood = csv('mood').filter((m) => m !== 'en-famille').join(',')
  return {
    ...EMPTY,
    q: sp.get('q') ?? '',
    when: sp.get('when'),
    cats: csv('cat'),
    price: sp.get('free') === '1' ? 'free' : /^\d{1,3}$/.test(sp.get('max') ?? '') ? sp.get('max') : null,
    arr: csv('arr'),
    zone: sp.get('zone') === 'paris' || sp.get('zone') === 'banlieue' ? (sp.get('zone') as 'paris' | 'banlieue') : null,
    family: csv('mood').includes('en-famille'),
    affiche: sp.get('affiche') === '1',
    extra: Object.fromEntries([...EXTRA.map((k) => [k, sp.get(k)]), ['mood', mood]].filter(([, v]) => v)),
  }
}

/** `noCinema` : sans texte ni catégorie, les séances de cinéma sont rangées à part. */
function toParams(f: Filters, opts: { noCinema: boolean }): string {
  const sp = new URLSearchParams()
  if (f.q.trim()) sp.set('q', f.q.trim())
  if (f.when) sp.set('when', f.when)
  if (f.cats.length) sp.set('cat', f.cats.join(','))
  else if (opts.noCinema) sp.set('xcat', 'cinema')
  const mood = [f.family ? 'en-famille' : null, f.extra.mood].filter(Boolean).join(',')
  if (mood) sp.set('mood', mood)
  if (f.price === 'free') sp.set('free', '1')
  else if (f.price) sp.set('max', f.price)
  if (f.arr.length) sp.set('arr', f.arr.join(','))
  if (f.zone) sp.set('zone', f.zone)
  if (f.near) {
    sp.set('lat', f.near.lat.toFixed(4))
    sp.set('lng', f.near.lng.toFixed(4))
  }
  for (const k of EXTRA) if (f.extra[k]) sp.set(k, f.extra[k])
  if (f.raw) sp.set('raw', '1')
  if (f.affiche) sp.set('affiche', '1')
  return sp.toString()
}

/** Mois d'un `when` (mois ou jour) ; jamais pour une plage (« en 2027 »). */
const monthOf = (when: string | null) => (when && !when.includes('..') && /^\d{4}-\d{2}/.test(when) ? when.slice(0, 7) : null)

// ── Regroupement par jour ─────────────────────────────────────────────────

interface DaySection {
  key: string
  title: string
  count: number | null
  data: CardEvent[]
}

export function groupByDay(events: CardEvent[], dayCounts: Map<string, number>, now = new Date()): DaySection[] {
  const sections: DaySection[] = []
  const seen = new Set<string>()
  for (const e of events) {
    // Un film peut revenir d'une page à l'autre sous une autre séance : une seule carte.
    const uniq = e.film ? `film:${e.film.slug}` : e.id
    if (seen.has(uniq)) continue
    seen.add(uniq)
    const start = new Date(e.startDate)
    const ongoing = start < now
    const key = ongoing ? 'en-cours' : parisISODate(new Date(start.getTime() - 4 * 3600_000))
    let s = sections.at(-1)
    if (!s || s.key !== key) {
      const label = ongoing ? 'En ce moment' : formatLongDay(new Date(`${key}T12:00:00Z`), now)
      s = { key, title: label.charAt(0).toUpperCase() + label.slice(1), count: dayCounts.get(key) ?? null, data: [] }
      sections.push(s)
    }
    s.data.push(e)
  }
  return sections
}

const PRICE_LABEL: Record<'free' | '20' | '50', string> = { free: 'Gratuit', '20': 'Moins de 20 €', '50': 'Moins de 50 €' }
const DAY_LETTERS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam']

const QUICK: Array<{ key: string; label: string }> = [
  { key: 'tonight', label: 'Ce soir' },
  { key: 'tomorrow', label: 'Demain' },
  { key: 'weekend', label: 'Ce week-end' },
  { key: 'week', label: 'Cette semaine' },
]

/** Libellé court d'une date choisie : « Ce soir », « Mars 2027 », « 14 févr. ». */
function whenLabel(when: string): string | null {
  const quick = QUICK.find((x) => x.key === when)
  if (quick) return quick.label
  if (/^\d{4}-\d{2}$/.test(when)) {
    const m = formatMonthLong(when)
    return m.charAt(0).toUpperCase() + m.slice(1)
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(when)) return formatShortDay(new Date(`${when}T12:00:00Z`))
  return null
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

type Sheet = 'when' | 'cat' | 'filters' | null

export default function Agenda() {
  const insets = useSafeAreaInsets()
  const params = useLocalSearchParams<{ p?: string; focus?: string; q?: string; t?: string }>()
  const [f, setF] = useState<Filters>(() => fromParams(params.p))
  const [text, setText] = useState(f.q)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [locating, setLocating] = useState(false)
  const [showOngoing, setShowOngoing] = useState(false)
  const input = useRef<React.ComponentRef<typeof TextInput>>(null)

  // Arrivée depuis l'accueil (« Par envie », « Tout voir », recherche) : les
  // filtres repartent de ce qui est demandé (état ajusté pendant le rendu).
  const routeKey = `${params.p ?? ''}|${params.q ?? ''}|${params.t ?? ''}`
  const [seenRoute, setSeenRoute] = useState(routeKey)
  if (routeKey !== seenRoute) {
    setSeenRoute(routeKey)
    const next = fromParams(params.p)
    if (params.q) next.q = params.q
    setF(next)
    setText(next.q)
  }
  useEffect(() => {
    if (params.focus !== '1') return
    const timer = setTimeout(() => input.current?.focus(), 250)
    return () => clearTimeout(timer)
  }, [params.focus, params.t])

  // La saisie part 350 ms après la dernière touche.
  useEffect(() => {
    if (text === f.q) return
    const t = setTimeout(() => setF((x) => ({ ...x, q: text, raw: false })), 350)
    return () => clearTimeout(t)
  }, [text, f.q])

  const noCinema = !f.q.trim() && !f.cats.length
  const listParams = toParams(f, { noCinema })
  const list = useAgenda(listParams)
  const first = list.data?.pages[0] as AgendaResponse | undefined
  const understood = first?.understood

  // Date lue dans le texte (« Angèle en mars ») : le texte cherché est alors le reste.
  const dateFromText = !f.when && !f.raw && understood?.when ? understood.when : null
  // Ce qui a été lu dans la phrase, devenu de vrais filtres : chaque étiquette et chaque compteur part de là.
  const typedText = !!f.q.trim() && !f.raw
  const hasExtra = Object.keys(f.extra).length > 0
  const state = (typedText || hasExtra) && understood && !list.isPlaceholderData ? agendaState(new URLSearchParams(listParams), understood) : null
  const read = state && typedText ? { ...fromParams(state.toString()), near: f.near } : f
  const textQ = read.q
  // Sans texte, on ne montre que ce qui n'a pas déjà son bouton (« Quand », « Quoi », « Filtres ») : jamais un filtre caché.
  const chips = !state || !understood
    ? []
    : typedText
      ? understoodChips(understood, state, f.q)
      : understoodChips(understood, state).filter((c) => /^(hour|pres|q|genre-|topic-|mood-(?!en-famille))/.test(c.key))
  const said = chips.some((c) => c.key !== 'q')
  // Mois (toujours) et jours du mois choisi : mêmes filtres, sans la date.
  const month = monthOf(f.when) ?? monthOf(dateFromText)
  const counts = useQuery({
    queryKey: ['agenda-counts', toParams({ ...read, when: null, affiche: false }, { noCinema }), month],
    queryFn: () => {
      const sp = new URLSearchParams(toParams({ ...read, when: month, affiche: false }, { noCinema }))
      sp.set('limit', '1')
      return api<AgendaResponse>(`/api/v2/agenda?${sp.toString()}`, { timeoutMs: 20_000 })
    },
    staleTime: 10 * 60_000,
  })
  const months = counts.data?.months ?? first?.months ?? []
  const days = counts.data?.days ?? []
  const dayCounts = useMemo(() => new Map(days.map((d) => [d.key, d.n])), [days])

  const events = useMemo(() => (list.data?.pages ?? []).flatMap((p) => p.events), [list.data])
  const ongoing = first?.ongoing ?? []
  const hasOngoing = ongoing.length > 0
  // Le soir du concert, la sortie est « en cours » : on la montre, au lieu de dire « rien ».
  const ongoingTotal = first?.ongoingTotal ?? ongoing.length
  const onlyOngoing = first?.total === 0 && hasOngoing
  // Près de moi : triées par distance, donc une seule section.
  const sections = useMemo(() => {
    if (!events.length) return []
    if (f.affiche) return [{ key: 'affiche', title: 'Déjà à l’affiche, ce qui ferme bientôt d’abord', count: null, data: events }]
    if (f.near) return [{ key: 'near', title: 'Autour de toi', count: null, data: events }]
    // Les expos et saisons déjà commencées sont dans « En cours » : pas une 2e fois dans la liste.
    const now = new Date()
    const rest = hasOngoing ? events.filter((e) => !(isLongRun(e) && new Date(e.startDate) < now)) : events
    return groupByDay(rest, dayCounts, now)
  }, [events, dayCounts, f.near, f.affiche, hasOngoing])

  /** Un filtre changé à la main part de ce qui a été compris ; il ne reste dans le champ que le texte cherché. */
  const change: typeof setF = (next) => {
    if (state && typedText) setText(read.q)
    setF((x) => {
      const from = state && typedText ? read : x
      return typeof next === 'function' ? next(from) : next
    })
  }

  const setWhen = (when: string | null) => {
    track('agenda_when', { kind: when ? (when.length === 7 ? 'month' : 'day') : 'all' })
    Haptics.selectionAsync().catch(() => {})
    // Une date choisie à la main remplace celle lue dans le texte.
    change((x) => ({ ...x, when }))
  }
  const toggleNear = async () => {
    if (f.near) return setF((x) => ({ ...x, near: null }))
    setLocating(true)
    const r = await locate()
    setLocating(false)
    if (r.ok) return setF((x) => ({ ...x, near: r.coords }))
    // Le message s'affiche derrière la feuille : on la ferme pour qu'il se lise.
    setSheet(null)
    showToast(locateMessage(r.reason))
  }
  const filterCount = (read.price ? 1 : 0) + (read.arr.length || read.zone ? 1 : 0) + (read.near ? 1 : 0) + (read.family ? 1 : 0)
  const active = filterCount > 0 || f.cats.length > 0 || !!f.when || hasExtra
  /** Ouvre l'Agenda sur ces paramètres (étiquette retirée, proposition choisie). */
  const apply = (params: string) => {
    const next = fromParams(params)
    setText(next.q)
    setF((x) => ({ ...next, near: x.near }))
  }
  const clearAll = () => {
    setText('')
    setF(EMPTY)
  }
  const fromText = dateFromText && understood?.whenLabel ? understood.whenLabel : null

  const whenText = f.when ? (whenLabel(f.when) ?? understood?.whenLabel ?? 'Dates') : fromText
  const catText = read.cats.length === 1 ? CATEGORY_BY_SLUG[read.cats[0]]?.plural : read.cats.length ? `${read.cats.length} envies` : null

  // Artistes et lieux : en tête seulement si on a tapé exactement leur nom.
  const typed = plain(textQ)
  const artists = first?.artists?.slice(0, 3) ?? []
  const venues = first?.venues ?? []
  const namesFirst = !!typed && (artists.some((a) => plain(a.name) === typed) || venues.some((v) => plain(v.name) === typed))
  const names =
    artists.length || venues.length ? (
      <View style={{ paddingBottom: 8 }}>
        {artists.length ? (
          <View style={styles.block}>
            <T v="micro" style={{ paddingHorizontal: GUTTER, marginBottom: 6 }}>
              Artistes
            </T>
            <View style={{ paddingHorizontal: GUTTER }}>
              {artists.map((a) => (
                <ArtistFollowButton key={a.key} artistKey={a.key} name={a.name} detail={`${a.dates} date${a.dates > 1 ? 's' : ''}`} />
              ))}
            </View>
          </View>
        ) : null}
        {venues.length ? (
          <View style={styles.block}>
            <T v="micro" style={{ paddingHorizontal: GUTTER, marginBottom: 8 }}>
              Lieux
            </T>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: GUTTER, gap: 8 }}>
              {venues.map((v) => (
                <Chip key={v.slug} small label={v.area ? `${v.name} · ${v.area}` : v.name} onPress={() => router.push({ pathname: '/lieux/[slug]', params: { slug: v.slug } })} />
              ))}
            </ScrollView>
          </View>
        ) : null}
      </View>
    ) : null

  const header = (
    <View>
      {f.affiche ? (
        <View style={styles.understood}>
          <T v="small">Déjà à l’affiche :</T>
          <Chip small label="Expos et saisons" active onPress={() => setF((x) => ({ ...x, affiche: false }))} trailing={<X size={14} color={colors.bg} />} />
        </View>
      ) : null}

      {said ? (
        <View style={styles.understood}>
          <T v="small">{typedText ? 'On a compris :' : 'Filtres :'}</T>
          {chips.map((c) => (
            <Chip key={c.key} small label={c.label} active onPress={() => apply(c.params)} trailing={<X size={14} color={colors.bg} />} />
          ))}
        </View>
      ) : null}
      {understood?.corrected ? (
        <View style={styles.understood}>
          <T v="small">Résultats pour « {understood.corrected.to} ».</T>
          <Chip small label={`Garder « ${understood.corrected.from} »`} onPress={() => setF((x) => ({ ...x, raw: true }))} />
        </View>
      ) : null}
      {understood?.ignored?.map((i) => (
        <T key={i.text} v="small" style={styles.said}>
          Pas pris en compte : « {i.text} ». {i.hint}
        </T>
      ))}
      {understood?.weekByDefault ? (
        <T v="small" style={styles.said}>
          Pas de jour indiqué : on montre les 7 prochains jours.
        </T>
      ) : null}

      {first?.total != null ? (
        <View style={styles.countRow}>
          <T v="small" style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontFamily: fonts.semibold }}>
              {countLabel(onlyOngoing ? ongoingTotal : first.total)}
            </Text>
            {onlyOngoing ? ' en ce moment' : ''}
            {f.near ? ', les plus proches d’abord' : ''}
          </T>
          {active ? <Chip small label="Tout effacer" onPress={clearAll} /> : null}
          {noCinema && !f.affiche ? (
            <Chip
              small
              label="Cinéma"
              icon={<Clapperboard size={15} color={colors.text} />}
              onPress={() => {
                track('agenda_cinema')
                setF((x) => ({ ...x, cats: ['cinema'] }))
              }}
            />
          ) : null}
        </View>
      ) : null}

      {/* Sans aucune sortie, artistes et lieux restent la seule réponse : en tête aussi. */}
      {namesFirst || (!events.length && !onlyOngoing) ? names : null}

      {ongoing.length ? (
        <View>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showOngoing || onlyOngoing }} onPress={() => setShowOngoing((x) => !x)} style={styles.ongoingHead}>
            <T v="smallStrong">{onlyOngoing ? `En ce moment · ${ongoingTotal}` : `En cours · ${ongoingTotal.toLocaleString('fr-FR')} à l’affiche`}</T>
            {onlyOngoing ? null : <ChevronDown size={18} color={colors.muted} style={{ transform: [{ rotate: showOngoing ? '180deg' : '0deg' }] }} />}
          </Pressable>
          {showOngoing || onlyOngoing
            ? (onlyOngoing ? ongoing.slice(0, 5) : ongoing).map((e) => (
                <View key={e.id} style={{ paddingHorizontal: GUTTER }}>
                  <EventCard event={e} variant="row" origin="agenda-affiche" />
                </View>
              ))
            : null}
          {(showOngoing || onlyOngoing) && ongoingTotal > (onlyOngoing ? Math.min(5, ongoing.length) : ongoing.length) ? (
            <Button
              label={`Tout voir · ${ongoingTotal} à l’affiche`}
              kind="secondary"
              compact
              style={{ alignSelf: 'flex-start', marginHorizontal: GUTTER, marginTop: 8 }}
              onPress={() => {
                setText(read.q)
                setF({ ...read, affiche: true })
              }}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  )

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[styles.head, { paddingTop: insets.top + 6 }]}>
        <T v="title1" accessibilityRole="header" style={{ paddingHorizontal: GUTTER }}>
          Agenda
        </T>
        <View style={styles.searchBox}>
          <Search size={19} color={colors.muted} />
          <TextInput
            ref={input}
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => setF((x) => ({ ...x, q: text, raw: false }))}
            placeholder="Un artiste, un lieu, « jazz samedi »…"
            placeholderTextColor={colors.faint}
            style={styles.searchInput}
            returnKeyType="search"
            autoCorrect={false}
            clearButtonMode="never"
            accessibilityLabel="Rechercher dans l’agenda"
            keyboardAppearance="dark"
          />
          {text ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Effacer la recherche" hitSlop={12} onPress={() => { setText(''); setF((x) => ({ ...x, q: '', raw: false })) }}>
              <X size={18} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.line}>
          <LineButton label={whenText ?? 'Quand'} on={!!whenText} onPress={() => setSheet('when')} />
          <LineButton label={catText ?? 'Quoi'} on={!!catText} onPress={() => setSheet('cat')} />
          <LineButton label={filterCount ? `Filtres · ${filterCount}` : 'Filtres'} on={filterCount > 0} filters onPress={() => setSheet('filters')} />
        </View>
      </View>

      {list.isError && !list.data ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(e) => e.id}
          contentInsetAdjustmentBehavior="automatic"
          stickySectionHeadersEnabled
          keyboardDismissMode="on-drag"
          ListHeaderComponent={header}
          renderSectionHeader={({ section }) => (
            <View style={styles.dayHead}>
              <Text style={styles.dayHeadTitle}>{section.title}</Text>
              {section.count != null ? (
                <Text style={styles.dayHeadCount}>
                  {section.count} sortie{section.count > 1 ? 's' : ''}
                </Text>
              ) : null}
            </View>
          )}
          renderSectionFooter={({ section }) => (!namesFirst && section.key === sections[0]?.key ? names : null)}
          renderItem={({ item }) => (
            <View style={{ paddingHorizontal: GUTTER }}>
              <EventCard event={item} variant="row" origin="agenda" />
            </View>
          )}
          onEndReachedThreshold={0.6}
          onEndReached={() => {
            if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage()
          }}
          ListEmptyComponent={
            list.isLoading || list.isPlaceholderData ? (
              <RowSkeleton count={6} />
            ) : onlyOngoing ? undefined : (
              <EmptyState
                title={first?.empty?.title ?? 'Rien pour ces critères'}
                text={
                  first?.empty?.alternatives.length
                    ? 'Change un seul critère :'
                    : first?.empty?.closest
                      ? undefined
                      : f.when ? 'Essaie une autre date, ou retire un filtre.' : 'Retire un filtre ou cherche autre chose.'
                }
                action={
                  first?.empty?.alternatives.length ? (
                    <View style={{ gap: 10 }}>
                      {first.empty.alternatives.map((a) => (
                        <Button key={a.params} label={`${a.label} · ${countLabel(a.n)}`} kind="secondary" compact onPress={() => apply(a.params)} />
                      ))}
                    </View>
                  ) : first?.empty?.closest ? (
                    <Button label={`Tu cherches ${first.empty.closest} ?`} kind="secondary" compact onPress={() => apply(new URLSearchParams({ q: first.empty!.closest! }).toString())} />
                  ) : active || f.q ? (
                    <Button label="Tout effacer" kind="secondary" compact onPress={clearAll} />
                  ) : undefined
                }
              />
            )
          }
          ListFooterComponent={
            list.isFetchingNextPage ? (
              <ActivityIndicator color={colors.accent} style={{ marginVertical: 24 }} />
            ) : events.length && !list.hasNextPage ? (
              <T v="small" style={{ textAlign: 'center', marginVertical: 28 }}>
                C’est tout pour cette période.
              </T>
            ) : (
              <View style={{ height: 24 }} />
            )
          }
          initialNumToRender={12}
          windowSize={9}
        />
      )}

      <FilterSheet sheet={sheet} onClose={() => setSheet(null)} f={read} setF={change} locating={locating} onNear={() => void toggleNear()} title={sheet === 'when' ? 'Quand' : sheet === 'cat' ? 'Quoi' : 'Filtres'}>
        {sheet === 'when' ? (
          <WhenPicker
            when={f.when ?? dateFromText}
            month={month}
            months={months}
            days={days}
            onPick={(when, done) => {
              setWhen(when)
              if (done) setSheet(null)
            }}
          />
        ) : null}
      </FilterSheet>
    </View>
  )
}

/** Un des 3 boutons de la ligne « Quand · Quoi · Filtres ». */
function LineButton({ label, on, filters, onPress }: { label: string; on: boolean; filters?: boolean; onPress: () => void }) {
  const Icon = filters ? SlidersHorizontal : ChevronDown
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress} style={({ pressed }) => [styles.lineBtn, on && styles.lineBtnOn, { opacity: pressed ? 0.8 : 1 }]}>
      <Text maxFontSizeMultiplier={1.4} numberOfLines={1} style={[styles.lineLabel, on && { color: colors.bg }]}>
        {label}
      </Text>
      <Icon size={15} color={on ? colors.bg : colors.text} />
    </Pressable>
  )
}

// ── Quand : raccourcis, mois avec leur nombre de sorties, jours du mois ────

function WhenPicker({
  when,
  month,
  months,
  days,
  onPick,
}: {
  when: string | null
  month: string | null
  months: NonNullable<AgendaResponse['months']>
  days: NonNullable<AgendaResponse['days']>
  /** `done` : le choix est complet, on peut fermer (un mois laisse choisir un jour). */
  onPick: (when: string | null, done: boolean) => void
}) {
  return (
    <>
      <Chip label="Tout ce qui vient" active={!when} onPress={() => onPick(null, true)} />
      {QUICK.map((x) => (
        <Chip key={x.key} label={x.label} active={when === x.key} onPress={() => onPick(x.key, true)} />
      ))}
      <View style={styles.months}>
        {months.map((m) => {
          const on = month === m.key
          return (
            <Pressable
              key={m.key}
              accessibilityRole="button"
              accessibilityLabel={`${m.label}, ${m.n} sorties`}
              accessibilityState={{ selected: on, disabled: m.n === 0 }}
              disabled={m.n === 0}
              onPress={() => onPick(on && when === m.key ? null : m.key, false)}
              style={[styles.month, on && styles.monthOn, m.n === 0 && { opacity: 0.4 }]}>
              <Text style={[styles.monthLabel, on && styles.monthLabelOn]}>{m.label}</Text>
              <Text style={[styles.monthCount, on && styles.monthLabelOn]}>{m.n.toLocaleString('fr-FR')}</Text>
            </Pressable>
          )
        })}
      </View>
      {month && days.length ? (
        <View style={styles.days}>
          {days.map((d) => {
            const on = when === d.key
            const wd = new Date(`${d.key}T12:00:00Z`).getUTCDay()
            return (
              <Pressable
                key={d.key}
                accessibilityRole="button"
                accessibilityLabel={`${formatLongDay(new Date(`${d.key}T12:00:00Z`))}, ${d.n} sorties`}
                accessibilityState={{ selected: on }}
                onPress={() => onPick(on ? d.key.slice(0, 7) : d.key, !on)}
                style={[styles.day, on && styles.dayOn]}>
                <Text style={[styles.dayLetter, on && { color: colors.accent }]}>{DAY_LETTERS[wd]}</Text>
                <Text style={[styles.dayNum, on && { color: colors.accent }]}>{Number(d.key.slice(8))}</Text>
                <View style={[styles.dot, { opacity: d.n > 0 ? 1 : 0 }]} />
              </Pressable>
            )
          })}
        </View>
      ) : null}
    </>
  )
}

// ── Feuilles (Quand, Quoi, Filtres) ───────────────────────────────────────

function FilterSheet({
  sheet,
  title,
  onClose,
  f,
  setF,
  locating,
  onNear,
  children,
}: {
  sheet: Sheet
  title: string
  onClose: () => void
  f: Filters
  setF: (fn: (x: Filters) => Filters) => void
  locating: boolean
  onNear: () => void
  children?: React.ReactNode
}) {
  const insets = useSafeAreaInsets()
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  return (
    <Modal visible={sheet != null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Fermer" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.grabber} />
        <T v="title2" style={{ marginBottom: 14 }}>
          {title}
        </T>
        <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={styles.sheetChips}>
          {children}
          {sheet === 'cat' ? (
            <>
              <Chip label="Tout" active={!f.cats.length} onPress={() => setF((x) => ({ ...x, cats: [] }))} />
              {CATEGORIES.map((c) => (
                <Chip key={c.slug} label={c.plural} active={f.cats.includes(c.slug)} onPress={() => setF((x) => ({ ...x, cats: toggle(x.cats, c.slug).slice(0, 4) }))} />
              ))}
            </>
          ) : null}
          {sheet === 'filters' ? (
            <>
              <Chip label={locating ? 'Position…' : 'Près de moi'} active={!!f.near} icon={<LocateFixed size={16} color={f.near ? colors.bg : colors.text} />} onPress={onNear} />
              <Chip label="En famille" active={f.family} onPress={() => setF((x) => ({ ...x, family: !x.family }))} />
              <T v="smallStrong" style={styles.sheetTitle}>
                Prix
              </T>
              {(['free', '20', '50'] as const).map((p) => (
                <Chip key={p} label={PRICE_LABEL[p]} active={f.price === p} onPress={() => setF((x) => ({ ...x, price: x.price === p ? null : p }))} />
              ))}
              <T v="smallStrong" style={styles.sheetTitle}>
                Où
              </T>
              <Chip label="Paris" active={f.zone === 'paris'} onPress={() => setF((x) => ({ ...x, zone: x.zone === 'paris' ? null : 'paris' }))} />
              <Chip label="Banlieue" active={f.zone === 'banlieue'} onPress={() => setF((x) => ({ ...x, zone: x.zone === 'banlieue' ? null : 'banlieue', arr: [] }))} />
              <View style={{ width: '100%' }} />
              {ARRONDISSEMENTS.map((a) => (
                <Chip key={a} small label={a} active={f.arr.includes(a)} onPress={() => setF((x) => ({ ...x, arr: toggle(x.arr, a).slice(0, 6), zone: x.zone === 'banlieue' ? null : x.zone }))} />
              ))}
            </>
          ) : null}
        </ScrollView>
        <Button label="Voir les sorties" onPress={onClose} style={{ marginTop: 16 }} />
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  head: { backgroundColor: colors.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingBottom: 10 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: GUTTER, marginTop: 12, minHeight: 48, paddingHorizontal: 14, borderRadius: radius.lg, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line },
  searchInput: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: colors.text, paddingVertical: 10 },
  line: { flexDirection: 'row', gap: 8, paddingHorizontal: GUTTER, paddingTop: 10 },
  lineBtn: { flex: 1, minHeight: HIT, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 8, borderRadius: radius.full, borderWidth: 1, borderColor: colors.line2 },
  lineBtnOn: { backgroundColor: colors.text, borderColor: colors.text },
  lineLabel: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  months: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 12 },
  month: { minWidth: 66, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12, borderWidth: 1, borderColor: colors.line2, alignItems: 'center' },
  monthOn: { backgroundColor: colors.text, borderColor: colors.text },
  monthLabel: { fontFamily: fonts.bold, fontSize: 14, color: colors.text },
  monthCount: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted, marginTop: 1 },
  monthLabelOn: { color: colors.bg },
  days: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: 4, paddingTop: 10 },
  day: { width: 44, paddingVertical: 6, borderRadius: 12, alignItems: 'center' },
  dayOn: { backgroundColor: colors.accentSoft },
  dayLetter: { fontFamily: fonts.semibold, fontSize: 11, textTransform: 'uppercase', color: colors.muted },
  dayNum: { fontFamily: fonts.bold, fontSize: 18, color: colors.text, marginTop: 1 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.accent, marginTop: 3 },
  said: { paddingHorizontal: GUTTER, marginTop: 8 },
  understood: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: GUTTER, marginTop: 12 },
  countRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: GUTTER, marginTop: 8, minHeight: HIT },
  block: { marginTop: 18 },
  ongoingHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: GUTTER, minHeight: 44 },
  dayHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingTop: 16, paddingBottom: 6, backgroundColor: colors.bg },
  dayHeadTitle: { ...type.title3, fontSize: 16, color: colors.text },
  dayHeadCount: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted },
  scrim: { flex: 1, backgroundColor: colors.scrimStrong },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: GUTTER, paddingTop: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.line2, marginBottom: 14 },
  sheetTitle: { width: '100%', marginTop: 10 },
  sheetChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
