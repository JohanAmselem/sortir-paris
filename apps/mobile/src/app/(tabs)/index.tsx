/**
 * Onglet « Sortir » (accueil 2.0, simplifié le 22/12/2026).
 *   En-tête (ce soir à Paris, une recherche, 4 pastilles visibles d'un coup) ·
 *   Trois idées pour ce soir (APP-002) ·
 *   Ça commence bientôt (seulement « près de moi ») · Notre choix · Pour toi ·
 *   Par envie · Ce week-end · À réserver (sinon Les grosses dates) ·
 *   Bientôt fini (sinon Expos du moment) · Alertes concerts.
 * « Demain » et les autres dates sont dans l'Agenda.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, FlatList, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { Bell, ChevronRight, Dices, Sparkles, UserRound } from 'lucide-react-native'
import type { CardEvent, EnvieTile, HomeWhen } from '@/shared'
import { formatShortDay, formatTime, hasTastes, hdImageUrl, homeDay, homeIsStale, isDeepNight, isOtherDay } from '@/shared'
import { useDeadlines, useForYou, useHomeV2, useLetter, useSoon } from '@/lib/queries'
import { useAuth } from '@/lib/auth'
import { markTastesAsked, useLocalState } from '@/lib/local-store'
import { locate, locateMessage, type Coords } from '@/lib/location'
import { errorMessage } from '@/lib/api'
import { showToast } from '@/lib/toast'
import { EventCard } from '@/components/EventCard'
import { Button, ErrorState, IconButton, Notice, RowSkeleton, SearchButton, SectionHeader, T } from '@/components/ui'
import { colors, fonts, GUTTER, HIT, radius } from '@/theme'
import { StatusBarBackdrop } from '@/components/StatusBarBackdrop'

const WHENS: Array<{ key: HomeWhen; label: string; title: string }> = [
  { key: 'tonight', label: 'Ce soir', title: 'Ce soir\nà Paris' },
  { key: 'weekend', label: 'Week-end', title: 'Ce week-end\nà Paris' },
]

/** De minuit à 4 h : cette nuit d'abord, puis le soir qui vient, avec son jour (SOR-002). */
function nightWhens(now: Date): typeof WHENS {
  const day = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long' }).format(now)
  return [
    { key: 'night', label: 'Cette nuit', title: 'Cette nuit\nà Paris' },
    { key: 'evening', label: `Ce soir, ${day}`, title: 'Ce soir\nà Paris' },
  ]
}

const DATE_FMT = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' })

/** Ouvre l'Agenda avec des filtres (même schéma que les URL du site). `t` : chaque geste repart de ces filtres. */
export function openAgenda(params = '', focus = false) {
  router.navigate({ pathname: '/agenda', params: { p: params, t: String(Date.now()), ...(focus ? { focus: '1' } : {}) } })
}

function Rail({ data, render, gap = 12 }: { data: CardEvent[]; render: (e: CardEvent) => React.ReactElement; gap?: number }) {
  return (
    <FlatList
      horizontal
      data={data}
      keyExtractor={(e) => e.id}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: GUTTER, gap }}
      renderItem={({ item }) => render(item)}
      initialNumToRender={3}
    />
  )
}

/** Pastille d'en-tête : les 4 tiennent sur la largeur, même sur un petit téléphone. */
function Pill({ label, active, onPress, a11y }: { label: string; active?: boolean; onPress: () => void; a11y?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, active && styles.pillOn, { opacity: pressed ? 0.8 : 1 }]}>
      <Text maxFontSizeMultiplier={1.4} numberOfLines={1} style={[styles.pillLabel, active && { color: colors.bg }]}>
        {label}
      </Text>
    </Pressable>
  )
}

/** « Billetterie ouverte » ou « Ouvre le 14 janv. à 10h ». */
function onSaleLabel(iso: string, now = new Date()): string {
  const at = new Date(iso)
  return at <= now ? 'Billetterie ouverte' : `Ouvre le ${formatShortDay(at, now)} à ${formatTime(at)}`
}

/**
 * Premier lancement : 3 questions sur les goûts, une seule fois, seulement si le
 * serveur sait s'en servir et si le compte n'en a pas déjà. Une notification ou un
 * lien ouvert entre-temps passe devant (l'accueil n'a alors plus le focus).
 */
function useOfferTastes(serverReady: boolean) {
  const { session, ready } = useAuth()
  const asked = useLocalState((s) => s.tastesAsked)
  const local = useLocalState((s) => s.tastes)
  const letter = useLetter()
  const unknown = !local && (session ? letter.isSuccess && !hasTastes(letter.data.tastes) : true)
  const offer = ready && serverReady && !asked && unknown
  useFocusEffect(
    useCallback(() => {
      if (!offer) return
      const timer = setTimeout(() => {
        markTastesAsked()
        router.push({ pathname: '/gouts', params: { debut: '1' } })
      }, 1200)
      return () => clearTimeout(timer)
    }, [offer])
  )
}

function Tile({ tile }: { tile: EnvieTile }) {
  const src = hdImageUrl(tile.imageUrl)
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tile.label} onPress={() => openAgenda(tile.params)} style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.85 : 1 }]}>
      {src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" /> : null}
      <LinearGradient colors={['rgba(0,0,0,0.05)', 'rgba(0,0,0,0.7)']} style={StyleSheet.absoluteFill} />
      <Text style={styles.tileLabel} numberOfLines={2}>
        {tile.label}
      </Text>
    </Pressable>
  )
}

/** Carte de « Pour toi » : la raison (« Parce que tu aimes le jazz ») sous la carte. */
function ReasonCard({ event }: { event: CardEvent }) {
  return (
    <View style={{ width: 200 }}>
      <EventCard event={event} variant="card" origin="pour-toi" />
      {event.reason ? (
        <Text style={styles.reason} numberOfLines={2}>
          {event.reason}
        </Text>
      ) : null}
    </View>
  )
}

/** Assez haut pour qu'un rechargement ne fasse pas perdre ce qu'on lit. */
const TOP_PX = 40
const CHECK_MS = 30_000
/** Sans réseau, on ne redemande pas à chaque contrôle. */
const RETRY_MS = 2 * 60_000

interface Loaded {
  at: number
  reload: () => void
}

/**
 * Le jour de l'accueil. Une appli laissée ouverte change de jour toute seule : à la date suivante, ou après
 * 30 minutes, l'accueil se recharge. Si on est en train de lire plus bas, il attend le retour en haut.
 */
function useHomeDay(loaded: React.RefObject<Loaded>) {
  const [now, setNow] = useState(() => new Date())
  const top = useRef(true)
  const tried = useRef(0)
  const check = useCallback(() => {
    if (AppState.currentState !== 'active' || !top.current) return
    const t = new Date()
    setNow((n) => (homeDay(n) === homeDay(t) ? n : t))
    if (!homeIsStale(loaded.current.at, t) || t.getTime() - tried.current < RETRY_MS) return
    tried.current = t.getTime()
    loaded.current.reload()
  }, [loaded])
  useFocusEffect(
    useCallback(() => {
      check()
      const timer = setInterval(check, CHECK_MS)
      const sub = AppState.addEventListener('change', check)
      return () => {
        clearInterval(timer)
        sub.remove()
      }
    }, [check])
  )
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const was = top.current
      top.current = e.nativeEvent.contentOffset.y <= TOP_PX
      if (top.current && !was) check()
    },
    [check]
  )
  return { now, onScroll }
}

export default function Sortir() {
  const [picked, setWhen] = useState<HomeWhen | null>(null)
  const loaded = useRef<Loaded>({ at: 0, reload: () => {} })
  const { now, onScroll } = useHomeDay(loaded)
  const deepNight = isDeepNight(now)
  // De minuit à 4 h : cette nuit. Rien d'ouvert, ou un serveur qui ne connaît pas la nuit : le soir qui vient.
  const first = useHomeV2(deepNight ? 'night' : 'tonight')
  const quiet = deepNight && !!first.data && (first.data.when !== 'night' || first.data.count === 0)
  // Un choix de la nuit ne vaut plus le matin, et l'inverse.
  const kept = picked && (picked === 'weekend' || deepNight === (picked === 'night' || picked === 'evening')) ? picked : null
  const when: HomeWhen = kept ?? (deepNight ? (quiet ? 'evening' : 'night') : 'tonight')
  const [coords, setCoords] = useState<Coords | null>(null)
  const [locating, setLocating] = useState(false)
  const { session } = useAuth()
  const home = useHomeV2(when, coords)
  // Les sorties d'hier ne s'affichent plus sous la date d'aujourd'hui. Sans réseau, elles restent, avec leur date.
  const outdated = home.dataUpdatedAt < now.getTime() && isOtherDay(home.dataUpdatedAt, now)
  const data = outdated && !home.isError ? undefined : home.data
  const whens = !deepNight ? WHENS : quiet ? [{ ...WHENS[0], key: 'evening' as const }, WHENS[1]] : nightWhens(now)
  const current = whens.find((w) => w.key === when) ?? whens[0]
  const forYou = useForYou()
  const deadlines = useDeadlines()
  const soon = useSoon(coords)
  useOfferTastes(deadlines.isSuccess)

  // Les nouveautés se taisent quand le serveur ne les connaît pas ou ne répond pas.
  const toBook = deadlines.data?.toBook ?? []
  const ending = deadlines.data?.ending ?? []
  const soonEvents = coords ? (soon.data?.events ?? []) : []
  const refreshAll = () => {
    void home.refetch()
    void deadlines.refetch()
    if (forYou.isEnabled) void forYou.refetch()
    if (coords) void soon.refetch()
  }
  useEffect(() => {
    loaded.current = { at: home.dataUpdatedAt, reload: refreshAll }
  })

  const toggleNear = async () => {
    if (coords) return setCoords(null)
    setLocating(true)
    const r = await locate()
    setLocating(false)
    if (r.ok) setCoords(r.coords)
    else showToast(locateMessage(r.reason))
  }

  const count = data && data.when === when ? data.count : null
  const today = DATE_FMT.format(outdated && data ? new Date(home.dataUpdatedAt) : new Date(Math.max(now.getTime(), home.dataUpdatedAt)))

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 40 }}
        onScroll={onScroll}
        scrollEventThrottle={100}
        refreshControl={<RefreshControl tintColor={colors.muted} refreshing={home.isRefetching && !home.isPlaceholderData} onRefresh={refreshAll} />}>
        <View style={styles.topbar}>
          <Text style={styles.logo} accessibilityRole="header" accessibilityLabel="Paname Club">
            PANAME<Text style={styles.logoClub}>CLUB</Text>
          </Text>
          <IconButton label={session ? 'Mon compte et mes réglages' : 'Se connecter, réglages'} onPress={() => router.push('/reglages')}>
            <UserRound size={19} color={colors.text2} />
          </IconButton>
        </View>

        <View style={{ paddingHorizontal: GUTTER, marginTop: 14 }}>
          <T v="display" accessibilityRole="header">
            {coords ? current.title.replace('à Paris', 'près de toi') : current.title}
          </T>
          <T v="small" style={{ marginTop: 8 }}>
            {when === 'weekend' ? current.label : today.charAt(0).toUpperCase() + today.slice(1)}
            {count != null ? ` · ${count.toLocaleString('fr-FR')} sortie${count > 1 ? 's' : ''}${when === 'night' ? ' encore en cours' : ''}` : ''}
          </T>
          {data?.ongoing && data.when === when ? (
            <T v="small" style={{ color: colors.faint }}>
              En plus : {data.ongoing.toLocaleString('fr-FR')} expo{data.ongoing > 1 ? 's' : ''} et saison{data.ongoing > 1 ? 's' : ''} · Cinéma à part
            </T>
          ) : null}
          <SearchButton onPress={() => openAgenda('', true)} style={{ marginTop: 16 }} />
        </View>

        <View style={styles.pills}>
          {whens.map((w) => (
            <Pill key={w.key} label={w.label} active={when === w.key} onPress={() => setWhen(w.key)} />
          ))}
          <Pill label="Gratuit" a11y={`Sorties gratuites, ${when === 'weekend' ? 'ce week-end' : 'ce soir'}`} onPress={() => openAgenda(`when=${when}&free=1`)} />
          <Pill label={locating ? 'Position…' : 'Près de moi'} active={!!coords} onPress={() => void toggleNear()} />
        </View>

        <Pressable accessibilityRole="button" accessibilityLabel="Trois idées pour ce soir. Départ, budget, heure de retour" onPress={() => router.push('/trois-choix')} style={({ pressed }) => [styles.ideas, { opacity: pressed ? 0.8 : 1 }]}>
          <Dices size={22} color={colors.accent} />
          <View style={{ flex: 1 }}>
            <T v="bodyStrong">Trois idées pour ce soir</T>
            <T v="small" style={{ color: colors.text2 }}>
              Départ, budget, heure de retour
            </T>
          </View>
          <ChevronRight size={18} color={colors.accent} />
        </Pressable>

        {home.isError && data ? <View style={{ marginTop: 16 }}><Notice text="Hors connexion : les idées telles que chargées la dernière fois." tone="warning" /></View> : null}

        {!data ? (
          home.isError ? (
            <View style={{ height: 320 }}>
              <ErrorState message={errorMessage(home.error)} onRetry={() => void home.refetch()} />
            </View>
          ) : (
            <View style={{ marginTop: 24 }}>
              <RowSkeleton count={5} />
            </View>
          )
        ) : (
          <>
            {soonEvents.length ? (
              <View style={styles.section}>
                <SectionHeader title="Ça commence bientôt" subtitle="Dans les 2 heures, près de toi" />
                <Rail data={soonEvents} render={(e) => <EventCard event={e} variant="card" origin="bientot" />} />
              </View>
            ) : null}

            <View style={styles.section}>
              <SectionHeader title={data.picksTitle ?? 'Notre choix'} onMore={() => openAgenda(`when=${when}`)} moreLabel={when === 'tonight' || when === 'evening' ? 'Tout ce soir' : 'Tout voir'} />
              {data.picks.length ? (
                <Rail data={data.picks} gap={14} render={(e) => <EventCard event={e} variant="poster" origin="choix" />} />
              ) : (
                <T v="small" style={{ paddingHorizontal: GUTTER }}>
                  {coords ? 'Rien d’assez proche pour l’instant : élargis à tout Paris.' : 'Rien de prévu pour l’instant.'}
                </T>
              )}
            </View>

            {forYou.data?.personalized ? (
              <View style={styles.section}>
                <SectionHeader title="Pour toi" subtitle="Cette semaine" onMore={() => router.push('/gouts')} moreLabel="Mes goûts" />
                {forYou.data.events.length ? (
                  <Rail data={forYou.data.events} render={(e) => <ReasonCard event={e} />} />
                ) : (
                  <T v="small" style={{ paddingHorizontal: GUTTER }}>
                    Rien cette semaine pour tes goûts : élargis-les pour voir plus de sorties.
                  </T>
                )}
              </View>
            ) : deadlines.isSuccess && !forYou.isFetching && !forYou.isError ? (
              <Pressable accessibilityRole="button" onPress={() => router.push('/gouts')} style={({ pressed }) => [styles.invite, { opacity: pressed ? 0.8 : 1 }]}>
                <Sparkles size={20} color={colors.accent} />
                <View style={{ flex: 1 }}>
                  <T v="bodyStrong">Des sorties pour toi</T>
                  <T v="small">Dis-nous ce que tu aimes, en 30 secondes.</T>
                </View>
                <ChevronRight size={18} color={colors.muted} />
              </Pressable>
            ) : null}

            <View style={styles.section}>
              <SectionHeader title="Par envie" />
              <View style={styles.tiles}>
                {data.envies.map((t) => (
                  <Tile key={t.slug} tile={t} />
                ))}
              </View>
            </View>

            {when !== 'weekend' && data.weekend.length ? (
              <View style={styles.section}>
                <SectionHeader title="Ce week-end" onMore={() => openAgenda('when=weekend')} moreLabel="Tout le week-end" />
                <Rail data={data.weekend} render={(e) => <EventCard event={e} variant="card" origin="week-end" />} />
              </View>
            ) : null}

            {toBook.length ? (
              <View style={styles.section}>
                <SectionHeader title="À réserver" subtitle="Les grandes dates dont la billetterie ouvre" onMore={() => openAgenda('cat=concerts')} moreLabel="Agenda" />
                <FlatList
                  horizontal
                  data={toBook}
                  keyExtractor={(b) => b.event.id}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: GUTTER, gap: 12 }}
                  renderItem={({ item }) => (
                    <View>
                      <EventCard event={item.event} variant="big" origin="a-reserver" />
                      <Text style={styles.onSale}>{onSaleLabel(item.onSaleAt)}</Text>
                    </View>
                  )}
                  initialNumToRender={3}
                />
              </View>
            ) : data.bigDates.length ? (
              <View style={styles.section}>
                <SectionHeader title="Les grosses dates" subtitle="Les grandes salles, des mois à l’avance" onMore={() => openAgenda('cat=concerts')} moreLabel="Agenda" />
                <Rail data={data.bigDates} render={(e) => <EventCard event={e} variant="big" origin="grosses-dates" />} />
              </View>
            ) : null}

            {ending.length ? (
              <View style={styles.section}>
                <SectionHeader title="Bientôt fini" subtitle="Les derniers jours pour y aller" onMore={() => openAgenda('affiche=1')} moreLabel="Tout voir" />
                <Rail data={ending} render={(e) => <EventCard event={e} variant="card" origin="bientot-fini" />} />
              </View>
            ) : data.expos.length ? (
              <View style={styles.section}>
                <SectionHeader title="Expos du moment" onMore={() => openAgenda('cat=expos')} moreLabel="Toutes" />
                <View style={{ paddingHorizontal: GUTTER }}>
                  {data.expos.slice(0, 4).map((e) => (
                    <EventCard key={e.id} event={e} variant="row" origin="expos" />
                  ))}
                </View>
              </View>
            ) : null}

            <View style={styles.alertCard}>
              <View style={styles.alertKicker}>
                <Bell size={15} color={colors.accent} />
                <T v="micro">Alertes concerts</T>
              </View>
              <T v="title2" style={{ marginTop: 8 }}>
                Ne rate plus tes artistes
              </T>
              <T v="small" style={{ marginTop: 6, color: colors.text2 }}>
                Une notification dès qu’ils annoncent une date à Paris, puis la veille du concert.
              </T>
              <Button
                label="Choisir mes artistes"
                kind="light"
                compact
                style={{ alignSelf: 'flex-start', marginTop: 14 }}
                onPress={() => (session ? router.push('/compte/artistes') : router.push({ pathname: '/connexion', params: { raison: 'alertes' } }))}
              />
            </View>
          </>
        )}
      </ScrollView>
      <StatusBarBackdrop color={colors.bg} />
    </View>
  )
}

const styles = StyleSheet.create({
  topbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingTop: 4 },
  logo: { fontFamily: fonts.extrabold, fontSize: 15, letterSpacing: 2.2, color: colors.text },
  logoClub: { fontFamily: fonts.regular, color: colors.accent },
  pills: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: GUTTER, gap: 6, paddingTop: 14 },
  pill: { flexGrow: 1, minHeight: HIT, paddingHorizontal: 7, borderRadius: radius.full, borderWidth: 1, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' },
  pillOn: { backgroundColor: colors.text, borderColor: colors.text },
  pillLabel: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  ideas: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 10, marginHorizontal: GUTTER, paddingHorizontal: 16, paddingVertical: 10, borderRadius: radius.xl, backgroundColor: colors.accentSoft },
  invite: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 24, marginHorizontal: GUTTER, padding: 14, borderRadius: radius.lg, backgroundColor: colors.accentSoft },
  reason: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, color: colors.accent, marginTop: 4 },
  onSale: { fontFamily: fonts.semibold, fontSize: 14, color: colors.accent, marginTop: 8 },
  section: { marginTop: 32 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: GUTTER },
  tile: { width: '31.9%', height: 92, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surface2, justifyContent: 'flex-end', padding: 10 },
  tileLabel: { fontFamily: fonts.bold, fontSize: 14, lineHeight: 17, color: colors.white },
  alertCard: { marginTop: 32, marginHorizontal: GUTTER, padding: 18, borderRadius: radius.xl, backgroundColor: colors.plum, borderWidth: 1, borderColor: colors.accentLine },
  alertKicker: { flexDirection: 'row', alignItems: 'center', gap: 8 },
})
