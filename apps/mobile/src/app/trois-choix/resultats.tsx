/**
 * « Trois idées pour ce soir » (APP-002), les résultats : trois sorties sur un écran, chacune avec son calcul.
 * On peut en changer une, revenir aux questions, ou proposer les trois à des amis.
 */
import { useMemo, useState } from 'react'
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { ChevronRight, Send } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MARGIN_MIN, askedLine, changeOne, comparedReasons, leaveOptions, nothingTitle, pickThree, stationBySlug, type EveningChoice, type EveningResponse, type EveningUnlock } from '@/shared'
import { IdeaCard } from '@/components/evening/IdeaCard'
import { TopBar } from '@/components/evening/TopBar'
import { Button, ErrorState, RowSkeleton, T } from '@/components/ui'
import { shareInvite } from '@/lib/actions'
import { track } from '@/lib/analytics'
import { errorMessage } from '@/lib/api'
import { setAnswers, useAnswers, useMinute } from '@/lib/evening'
import { useCreateInvite, useEvening } from '@/lib/queries'
import { colors, fonts, GUTTER, radius } from '@/theme'

interface Shown {
  of: EveningResponse
  shown: EveningChoice[]
  seen: string[]
}

const count = (n: number, when: string) => `${n === 1 ? 'Une sortie possible' : n === 2 ? 'Deux sorties possibles' : 'Trois sorties'} ${when}`

export default function Results() {
  const insets = useSafeAreaInsets()
  const now = useMinute()
  const a = useAnswers()
  const { depart, t } = useLocalSearchParams<{ depart?: string; t?: string }>()
  const from = stationBySlug(depart)
  const [when, setWhen] = useState<'tonight' | 'tomorrow'>('tonight')
  const params = new URLSearchParams({ from: from?.slug ?? '', budget: a.budget, back: a.back, leave: a.leave, when }).toString()
  const q = useEvening(params, t ?? '', !!from)
  const invite = useCreateInvite()
  const [changed, setChanged] = useState<Shown | null>(null)
  const first = useMemo<Shown | null>(() => {
    if (!q.data) return null
    const shown = pickThree(q.data.choices)
    return { of: q.data, shown, seen: shown.map((c) => c.event.id) }
  }, [q.data])
  // « Changer celle-ci » ne vaut que pour la recherche affichée.
  const found = changed && changed.of === q.data ? changed : first

  if (!from) return <Redirect href="/trois-choix" />

  const evening = when === 'tomorrow' ? 'demain soir' : 'ce soir'
  const shown = found?.shown ?? []
  const reasons = comparedReasons(shown)
  const unlock = found?.of.unlock ?? []

  const change = (i: number) => {
    const next = found && changeOne(found.of.choices, found.shown, found.seen, i)
    if (!next) return
    track('three_choices_swap')
    setChanged({ of: found.of, ...next })
    AccessibilityInfo.announceForAccessibility(`À la place : ${next.shown[i].event.title}`)
  }
  const loosen = (u: EveningUnlock) => {
    setAnswers({ budget: u.budget, back: u.back, leave: u.when === 'tonight' && !leaveOptions(new Date()).includes(u.leave) ? 'maintenant' : u.leave })
    setWhen(u.when)
  }
  const propose = () =>
    invite.mutate(
      shown.map((c) => ({ id: c.event.id, at: c.event.session ? new Date(c.event.startDate).toISOString() : undefined })),
      {
        onSuccess: (r) => {
          track('invite_poll', { choices: shown.length })
          void shareInvite(r.message)
        },
      }
    )

  return (
    <View style={styles.screen}>
      <TopBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: GUTTER, paddingTop: 10, paddingBottom: shown.length > 1 ? 24 : insets.bottom + 24 }}>
        <T v="title2" accessibilityRole="header" accessibilityLiveRegion="polite">
          {!found ? (q.isError ? 'Pas de réponse' : 'On cherche…') : shown.length ? count(shown.length, evening) : nothingTitle(a.budget, a.back, when)}
        </T>
        <View style={styles.asked}>
          <T v="small" style={{ flex: 1 }}>
            {askedLine(from.name, a.leave, a.budget, a.back)}
          </T>
          <Pressable accessibilityRole="button" accessibilityLabel="Modifier mes réponses" hitSlop={16} onPress={() => (router.canGoBack() ? router.back() : router.replace('/trois-choix'))}>
            <Text maxFontSizeMultiplier={1.5} style={styles.edit}>Modifier</Text>
          </Pressable>
        </View>

        {!found ? (
          q.isError ? (
            <View style={{ height: 240 }}>
              <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
            </View>
          ) : (
            <View style={{ marginHorizontal: -GUTTER, marginTop: 12 }}>
              <RowSkeleton count={3} />
            </View>
          )
        ) : null}

        <View style={{ gap: 10 }}>
          {shown.map((c, i) => (
            <IdeaCard key={c.event.id} choice={c} reason={reasons[i]} people={a.people} now={now} onChange={found!.of.choices.length > shown.length ? () => change(i) : null} />
          ))}
        </View>
        {shown.length ? (
          <T v="small" style={{ marginTop: 14 }}>
            Trajets estimés depuis {from.name}, {MARGIN_MIN} minutes d’avance comprises. ≈ : une estimation.
          </T>
        ) : null}

        {unlock.length ? (
          <View style={{ marginTop: shown.length ? 28 : 8 }}>
            {shown.length ? (
              <T v="title3" accessibilityRole="header">
                Pour en voir plus
              </T>
            ) : null}
            <T v="body">Change un seul critère :</T>
            {unlock.map((u) => (
              <Pressable key={u.label} accessibilityRole="button" onPress={() => loosen(u)} style={({ pressed }) => [styles.unlock, { opacity: pressed ? 0.7 : 1 }]}>
                <T v="bodyStrong" style={{ flex: 1 }}>
                  {u.label}
                </T>
                <Text style={styles.edit}>{u.count == null ? 'voir' : `${u.count} idée${u.count > 1 ? 's' : ''}`}</Text>
                <ChevronRight size={16} color={colors.accent} />
              </Pressable>
            ))}
            <T v="small" style={{ marginTop: 12 }}>
              On ne complète jamais avec une sortie hors budget ou trop tardive.
            </T>
          </View>
        ) : found && !shown.length ? (
          <Button label="Voir l’agenda" kind="secondary" compact onPress={() => router.navigate({ pathname: '/agenda', params: { p: `when=${when}` } })} style={{ alignSelf: 'flex-start', marginTop: 12 }} />
        ) : null}
      </ScrollView>
      {shown.length > 1 ? (
        <View style={[styles.bar, { paddingBottom: insets.bottom + 8 }]}>
          <Button label={invite.isPending ? 'Un instant…' : 'Proposer à des amis'} kind="light" icon={<Send size={18} color={colors.bg} />} disabled={invite.isPending} onPress={propose} style={{ borderRadius: radius.full }} />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  asked: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6, marginBottom: 14 },
  edit: { fontFamily: fonts.semibold, fontSize: 14, color: colors.accent },
  unlock: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line2 },
  bar: { paddingHorizontal: GUTTER, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, backgroundColor: colors.bg },
})
