/**
 * Fiche événement 2.0 (maquette du 23/11/2026) : grande photo, 3 lignes claires
 * (quand, où, prix), UN seul bouton principal « Réserver » avec le prix, Garder
 * à côté ; calendrier et partage en haut ; suivre l'artiste en un geste ; autres
 * dates ; le même lieu. Plus d'avis (le Club sort, décision du 23/11).
 */
import { useEffect, useMemo, useState } from 'react'
import { FlatList, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LinearGradient } from 'expo-linear-gradient'
import { router, useLocalSearchParams } from 'expo-router'
import { ArrowRight, CalendarDays, CalendarPlus, ChevronLeft, MapPin, Share2, Ticket } from 'lucide-react-native'
import { formatCountdown, formatShortDay, formatTime, isLongRun, parisISODate, eventShareText, type CardEvent, type EventDetailV1 } from '@/shared'
import { countView, useCreateInvite, useEvent, useNewServer } from '@/lib/queries'
import { useSession } from '@/lib/auth'
import { errorMessage, RedirectSignal } from '@/lib/api'
import { addToCalendar, openBooking, openDirections, shareInvite, shareLink } from '@/lib/actions'
import { showToast } from '@/lib/toast'
import { useStatusBar } from '@/lib/status-bar'
import { EventImage } from '@/components/EventImage'
import { SaveButton } from '@/components/SaveButton'
import { EventCard } from '@/components/EventCard'
import { ArtistFollowButton } from '@/components/event/ArtistFollow'
import { Button, ErrorState, IconButton, Loading, Notice, SectionHeader, T } from '@/components/ui'
import { colors, fonts, GUTTER, radius, type } from '@/theme'

/** Titre, date, lieu et prix visibles sans défiler (FIC-008). */
const HERO = 330

function Fact({ icon, primary, secondary, action, onAction, onPress, label }: { icon: React.ReactNode; primary: string; secondary?: string | null; action?: string; onAction?: () => void; onPress?: () => void; label?: string }) {
  const body = (
    <>
      <View style={styles.factIcon}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={styles.factPrimary}>{primary}</Text>
        {secondary ? <Text style={styles.factSecondary}>{secondary}</Text> : null}
      </View>
      {action && onAction ? (
        <Pressable accessibilityRole="button" accessibilityLabel={action} hitSlop={10} onPress={onAction} style={styles.factAction}>
          <Text style={styles.factActionText}>{action}</Text>
        </Pressable>
      ) : null}
    </>
  )
  return onPress ? (
    <Pressable accessibilityRole="link" accessibilityLabel={label ?? primary} onPress={onPress} style={({ pressed }) => [styles.fact, { opacity: pressed ? 0.8 : 1 }]}>
      {body}
    </Pressable>
  ) : (
    <View style={styles.fact}>{body}</View>
  )
}

/** « Choisis ton jour » (FIC-002) : seulement quand la source donne toutes les séances. */
function DayPicker({ days, picked, onPick, closed }: { days: NonNullable<EventDetailV1['days']>; picked: number; onPick: (i: number) => void; closed?: string | null }) {
  return (
    <View style={styles.days}>
      <Text accessibilityRole="header" style={styles.daysTitle}>Choisis ton jour</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -GUTTER }} contentContainerStyle={{ paddingHorizontal: GUTTER, gap: 8 }}>
        {days.map((d, i) => (
          <Pressable
            key={d.key}
            accessibilityRole="button"
            accessibilityState={{ selected: i === picked }}
            accessibilityLabel={`${d.long}, ${d.hours}`}
            onPress={() => onPick(i)}
            style={[styles.day, i === picked && styles.dayOn]}
          >
            <Text style={[styles.dayWeek, i === picked && styles.dayTextOn]}>{d.label.split(' ')[0]}</Text>
            <Text style={[styles.dayNum, i === picked && styles.dayTextOn]}>{d.label.split(' ').slice(1).join(' ')}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {closed ? <Text style={[styles.factSecondary, { marginTop: 8 }]}>{closed}</Text> : null}
    </View>
  )
}

function Rail({ title, events }: { title: string; events: CardEvent[] }) {
  if (!events.length) return null
  return (
    <View style={{ marginTop: 32 }}>
      <SectionHeader title={title} />
      <FlatList
        horizontal
        data={events}
        keyExtractor={(e) => e.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: GUTTER, gap: 12 }}
        renderItem={({ item }) => <EventCard event={item} variant="card" origin="fiche" />}
      />
    </View>
  )
}

/** Un e-mail déjà adressé, avec la fiche concernée (FIC-003). */
const reportError = (ev: EventDetailV1) =>
  Linking.openURL(
    `mailto:contact@panameclub.fr?subject=${encodeURIComponent(`Une erreur sur « ${ev.title} »`)}&body=${encodeURIComponent(`La fiche : ${ev.webUrl}\n\nCe qui ne va pas : `)}`
  ).catch(() => showToast('Écris-nous à contact@panameclub.fr'))

export default function EventScreen() {
  useStatusBar('light')
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const insets = useSafeAreaInsets()
  const q = useEvent(slug)
  const ev = q.data?.event
  const invite = useCreateInvite()
  const canInvite = useNewServer()
  const [expanded, setExpanded] = useState(false)
  const [day, setDay] = useState(0)

  useEffect(() => {
    if (q.error instanceof RedirectSignal) router.replace({ pathname: '/evenements/[slug]', params: { slug: q.error.to } })
  }, [q.error])
  useEffect(() => {
    if (ev?.id) countView(ev.id)
  }, [ev?.id])

  // La sortie, sous forme de carte (pour « Garder »).
  const card = useMemo<CardEvent | null>(
    () =>
      ev
        ? {
            id: ev.id,
            slug: ev.slug,
            title: ev.shortTitle ?? ev.title,
            shortDesc: ev.shortDesc,
            imageUrl: ev.imageUrl,
            startDate: ev.startDate,
            endDate: ev.endDate,
            timeKnown: ev.timeKnown,
            priceMin: ev.priceMin,
            priceMax: ev.priceMax,
            priceStatus: ev.priceStatus,
            isFree: ev.isFree,
            ...(ev.priceFrom ? { priceFrom: true } : {}),
            ...(ev.priceGroup ? { priceGroup: true } : {}),
            saveCount: ev.saveCount,
            qualityScore: 0,
            category: ev.category ? { ...ev.category, icon: null } : null,
            venue: ev.venue ? { name: ev.venue.name, slug: ev.venue.slug, arrondissement: ev.venue.arrondissement, city: ev.venue.city, lat: ev.venue.lat, lng: ev.venue.lng } : null,
          }
        : null,
    [ev]
  )

  const back = (
    <View style={[styles.topBtns, { top: insets.top + 6 }]} pointerEvents="box-none">
      <IconButton label="Retour" onImage onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
        <ChevronLeft size={22} color={colors.white} />
      </IconButton>
    </View>
  )

  if (!ev || !card) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + 60 }}>
        {q.isLoading || q.error instanceof RedirectSignal ? <Loading /> : <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />}
        {back}
      </View>
    )
  }

  const data = q.data!
  const now = new Date()
  const start = new Date(ev.startDate)
  const longRun = isLongRun(ev)
  const description = (ev.description || ev.shortDesc || '').replace(/\s+\n/g, '\n').trim()
  const long = description.length > 420
  const area = ev.venue ? ev.venue.arrondissement ?? ev.venue.city : null
  // Le jour choisi, sinon la prochaine séance.
  const pickedDay = day > 0 ? ev.days?.[day] : undefined
  const whenPrimary = pickedDay ? `${pickedDay.long.charAt(0).toUpperCase()}${pickedDay.long.slice(1)}, ${pickedDay.hours}` : ev.when.primary
  const chosen = pickedDay?.start ?? ev.nextStart
  const countdown = !longRun && !ev.past && !ev.nextStart && !ev.pause ? formatCountdown(start, now) : null
  const whenSecondary = [ev.when.secondary, countdown].filter(Boolean).join(' · ') || null
  const priceKnown = ev.price.tone !== 'unknown'
  // Un serveur d'avant ne donne pas `detail` : on garde alors l'ancien calcul.
  const priceShort =
    ev.cta?.detail !== undefined
      ? ev.cta.detail
      : ev.price.tone === 'paid'
        ? ev.price.label.replace(/^(\d+) – (\d+ €)$/, 'dès $1 €').replace(/^Dès/, 'dès')
        : ev.price.tone === 'free'
          ? 'gratuit'
          : null
  const soldOut = ev.soldOut && !ev.past
  const showCta = !!ev.cta && !ev.past
  // Complet : le bouton mène ailleurs ce jour-là, la billetterie reste à côté du prix.
  const dayKey = parisISODate(start < now ? now : start)
  const tonight = parisISODate(start) === parisISODate(now)
  const nextOpen = soldOut ? data.otherDates.find((d) => !d.soldOut && new Date(d.startDate) > now) : undefined

  const onInvite = () => {
    if (invite.isPending) return
    // Sans compte aussi (PAR-003).
    invite.mutate([{ id: ev.id, at: chosen }], { onSuccess: (r) => void shareInvite(r.message) })
  }
  const onCalendar = async () => {
    // Heure inconnue ou longue série : journée entière (le jour même pour une expo en cours).
    const allDay = !chosen && (!ev.timeKnown || longRun)
    const from = chosen ? new Date(chosen) : longRun && start < now ? now : start
    const ok = await addToCalendar({
      title: ev.title,
      start: from,
      end: chosen ? new Date(from.getTime() + (ev.sessionMinutes ?? 120) * 60_000) : ev.endDate ? new Date(ev.endDate) : null,
      allDay,
      location: ev.venue ? [ev.venue.name, ev.venue.address, ev.venue.zipCode, ev.venue.city].filter(Boolean).join(', ') : null,
      url: ev.webUrl,
      notes: ev.shortDesc,
    })
    if (!ok) showToast('Impossible d’ouvrir le calendrier.')
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingBottom: (showCta ? 110 : 40) + insets.bottom }}>
        <View style={styles.hero}>
          <EventImage uri={ev.imageUrl} categorySlug={ev.category?.slug} title={ev.title} style={StyleSheet.absoluteFill} priority />
          <LinearGradient colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)', 'rgba(12,11,17,0)', colors.bg]} locations={[0, 0.28, 0.6, 1]} style={StyleSheet.absoluteFill} />
        </View>

        <View style={styles.body}>
          {ev.category ? <T v="micro">{ev.category.name}</T> : null}
          <T v="display" accessibilityRole="header" style={{ marginTop: 6 }} numberOfLines={5}>
            {ev.title}
          </T>

          {ev.cancelled ? <View style={styles.notice}><Notice text="Annulé ou reporté d’après l’organisateur : vérifie avant de te déplacer." tone="error" /></View> : null}
          {ev.linkDead && !ev.past && !ev.cancelled ? (
            <View style={styles.notice}>
              <Notice text="Séance à vérifier : la page de réservation ne répond plus. Regarde auprès du lieu avant de te déplacer." tone="warning" />
            </View>
          ) : null}
          {ev.past && !ev.cancelled && ev.comeback ? (
            <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/evenements/[slug]', params: { slug: ev.comeback!.slug } })} style={styles.notice}>
              <Notice text={`${ev.comeback.lead} ${ev.comeback.rest} Voir cette date`} tone="warning" />
            </Pressable>
          ) : ev.past && !ev.cancelled ? (
            <View style={styles.notice}><Notice text="Cette sortie est terminée." tone="warning" /></View>
          ) : null}

          {ev.pause && !ev.cancelled ? <View style={styles.notice}><Notice text={ev.pause} tone="warning" /></View> : null}

          <View style={styles.facts}>
            <Fact
              icon={<CalendarDays size={20} color={colors.text2} />}
              primary={whenPrimary}
              secondary={whenSecondary}
              action={!ev.past && !ev.pause ? 'Calendrier' : undefined}
              onAction={() => void onCalendar()}
            />
            {ev.days && !ev.past ? <DayPicker days={ev.days} picked={day} onPick={setDay} closed={ev.closedDays} /> : null}
            {ev.venue ? (
              <Fact
                icon={<MapPin size={20} color={colors.text2} />}
                primary={ev.venue.name}
                secondary={[ev.venue.address, area].filter(Boolean).join(' · ') || null}
                label={`Lieu : ${ev.venue.name}`}
                onPress={() => router.push({ pathname: '/lieux/[slug]', params: { slug: ev.venue!.slug } })}
                action="Itinéraire"
                onAction={() => openDirections({ lat: ev.venue!.lat, lng: ev.venue!.lng, name: ev.venue!.name, address: ev.venue!.address })}
              />
            ) : null}
            <Fact
              icon={<Ticket size={20} color={colors.text2} />}
              primary={soldOut ? 'Complet' : priceKnown ? ev.price.label : 'Prix sur la billetterie'}
              secondary={soldOut ? (ev.soldOutSeen ?? 'D’après la billetterie') : ev.priceNote !== undefined ? ev.priceNote : priceKnown && ev.price.tone !== 'free' ? 'Selon la billetterie' : null}
              action={soldOut && ev.cta ? 'Billetterie' : undefined}
              onAction={() => void openBooking(ev.cta!.url, ev.sourceLabel)}
            />
            {nextOpen ? (
              <Fact
                icon={<CalendarDays size={20} color={colors.text2} />}
                primary="Prochaine date près de Paris"
                secondary={[`${formatShortDay(new Date(nextOpen.startDate))} · ${formatTime(new Date(nextOpen.startDate))}`, nextOpen.venueName].filter(Boolean).join(' · ')}
                onPress={() => router.push({ pathname: '/evenements/[slug]', params: { slug: nextOpen.slug } })}
              />
            ) : null}
          </View>

          {!ev.past && canInvite && !ev.cancelled ? (
            <Button label={invite.isPending ? 'Un instant…' : 'Proposer à des amis'} kind="secondary" onPress={onInvite} style={{ marginTop: 16 }} />
          ) : null}

          {description ? (
            <View style={{ marginTop: 22 }}>
              <T v="body" numberOfLines={expanded || !long ? undefined : 8}>
                {description}
              </T>
              {long ? (
                <Pressable onPress={() => setExpanded((x) => !x)} accessibilityRole="button" hitSlop={10} style={{ marginTop: 8 }}>
                  <Text style={styles.more}>{expanded ? 'Réduire' : 'Lire la suite'}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          <T v="small" style={{ marginTop: 12, color: colors.faint }}>
            {ev.sourceSeen ? `${ev.sourceSeen} ` : `Infos : ${ev.sourceLabel}. Horaires et prix à confirmer sur la billetterie. `}
            <Text accessibilityRole="link" onPress={() => void reportError(ev)} style={{ fontFamily: fonts.semibold, color: colors.accent }}>
              Une erreur ? Dis-le nous
            </Text>
          </T>

          {data.artists.length ? (
            <View style={{ marginTop: 28 }}>
              <T v="title2" style={{ marginBottom: 12 }}>
                Alertes concerts
              </T>
              {data.artists.map((a) => (
                <ArtistFollowButton key={a.key} artistKey={a.key} name={a.name} />
              ))}
            </View>
          ) : null}

          {data.otherDates.length ? (
            <View style={{ marginTop: 28 }}>
              <T v="title2" style={{ marginBottom: 6 }}>
                Autres dates
              </T>
              {data.otherDates.slice(0, 8).map((d) => (
                <Pressable key={d.slug} accessibilityRole="link" onPress={() => router.push({ pathname: '/evenements/[slug]', params: { slug: d.slug } })} style={styles.dateRow}>
                  <Text style={styles.dateDay}>
                    {formatShortDay(new Date(d.startDate))} · {formatTime(new Date(d.startDate))}
                    {d.soldOut ? ' · complet' : ''}
                  </Text>
                  <Text style={styles.dateVenue} numberOfLines={1}>
                    {[d.venueName, d.arrondissement].filter(Boolean).join(' · ')}
                  </Text>
                </Pressable>
              ))}
              {data.workSlug && data.otherDates.length > 8 ? (
                <Button label="Toutes les dates" kind="secondary" compact style={{ alignSelf: 'flex-start', marginTop: 12 }} onPress={() => router.push({ pathname: '/oeuvres/[slug]', params: { slug: data.workSlug! } })} />
              ) : null}
            </View>
          ) : null}
        </View>

        <Rail title={ev.venue ? `À ${ev.venue.name}` : 'Au même endroit'} events={data.sameVenue} />
        <Rail title="Dans le même esprit" events={data.similar} />
      </ScrollView>

      <View style={[styles.topBtns, { top: insets.top + 6 }]} pointerEvents="box-none">
        <IconButton label="Retour" onImage onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
          <ChevronLeft size={22} color={colors.white} />
        </IconButton>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {!ev.past ? (
            <IconButton label="Ajouter au calendrier" onImage onPress={() => void onCalendar()}>
              <CalendarPlus size={19} color={colors.white} />
            </IconButton>
          ) : null}
          <IconButton label="Partager" onImage onPress={() => void shareLink(eventShareText({ ...ev, title: ev.shortTitle ?? ev.title }), ev.webUrl)}>
            <Share2 size={19} color={colors.white} />
          </IconButton>
        </View>
      </View>

      <View style={[styles.ctaBar, { paddingBottom: insets.bottom + 10 }]}>
        <SaveButton event={card} size={20} style={styles.ctaSave} />
        {soldOut ? (
          <Button
            label={tonight ? 'Trois autres idées ce soir' : 'D’autres idées ce jour-là'}
            trailing={<ArrowRight size={18} color={colors.white} />}
            onPress={() => (tonight ? router.push('/trois-choix') : router.navigate({ pathname: '/agenda', params: { p: `when=${dayKey}`, t: String(Date.now()) } }))}
            style={{ flex: 1 }}
          />
        ) : showCta ? (
          <Button
            label={ev.cta!.label === 'Réserver' || /billet/i.test(ev.cta!.label) ? 'Réserver' : ev.cta!.label}
            trailing={
              <>
                {priceShort ? <Text style={styles.ctaPrice}>· {priceShort}</Text> : null}
                <ArrowRight size={18} color={colors.white} />
              </>
            }
            onPress={() => void openBooking(ev.cta!.url, ev.sourceLabel)}
            style={{ flex: 1 }}
          />
        ) : (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <T v="small">{ev.past ? 'Sortie terminée' : 'Pas de billetterie en ligne : infos sur place.'}</T>
          </View>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  hero: { height: HERO, backgroundColor: colors.surface2 },
  topBtns: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
  body: { paddingHorizontal: GUTTER, marginTop: -44 },
  notice: { marginHorizontal: -GUTTER, marginTop: 14 },
  facts: { marginTop: 20, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, minHeight: 60 },
  factIcon: { width: 24, alignItems: 'center' },
  factPrimary: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 21, color: colors.text },
  factSecondary: { ...type.small, color: colors.muted, marginTop: 1 },
  factAction: { minHeight: 44, justifyContent: 'center', paddingLeft: 8 },
  factActionText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.accent },
  days: { paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  daysTitle: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text, marginBottom: 8 },
  day: { minWidth: 56, minHeight: 56, borderRadius: 18, borderWidth: 1, borderColor: colors.line2, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  dayOn: { backgroundColor: colors.text, borderColor: colors.text },
  dayWeek: { fontFamily: fonts.medium, fontSize: 14, color: colors.text },
  dayNum: { fontFamily: fonts.bold, fontSize: 15, color: colors.text },
  dayTextOn: { color: colors.bg },
  more: { fontFamily: fonts.semibold, fontSize: 15, color: colors.accent },
  dateRow: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  dateDay: { fontFamily: fonts.semibold, fontSize: 16, color: colors.text },
  dateVenue: { ...type.small, color: colors.muted, marginTop: 1 },
  ctaBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: GUTTER,
    paddingTop: 12,
    backgroundColor: colors.glass,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  ctaSave: { width: 52, height: 52, borderRadius: 16, borderWidth: 1, borderColor: colors.line2, backgroundColor: 'transparent' },
  ctaPrice: { fontFamily: fonts.medium, fontSize: 14, color: colors.onImage },
})
