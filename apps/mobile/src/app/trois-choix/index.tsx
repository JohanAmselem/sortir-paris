/**
 * « Trois idées pour ce soir » (APP-002), les questions : les mêmes que sur le site (/trois-choix).
 * La position ne quitte pas le téléphone : seule la station la plus proche est envoyée.
 */
import { useMemo, useState } from 'react'
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import { LocateFixed } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BACK_TIMES, EVENING_BUDGETS, PEOPLE, findStation, leaveLabel, leaveOptions, nearestStation, suggestStations } from '@/shared'
import { Choice } from '@/components/evening/Choice'
import { TopBar } from '@/components/evening/TopBar'
import { Button, Chip, T } from '@/components/ui'
import { setAnswers, useAnswers, useMinute } from '@/lib/evening'
import { getLocalState, saveStation } from '@/lib/local-store'
import { locate, locateMessage } from '@/lib/location'
import { colors, fonts, GUTTER, radius } from '@/theme'

function Pills<V extends string>({ label, options, value, onChange }: { label: string; options: readonly { id: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <View style={styles.block}>
      <T v="bodyStrong">{label}</T>
      <View style={styles.pills}>
        {options.map((o) => (
          <Chip key={o.id} label={o.label} active={o.id === value} onPress={() => onChange(o.id)} />
        ))}
      </View>
    </View>
  )
}

export default function Questions() {
  const insets = useSafeAreaInsets()
  const now = useMinute()
  const a = useAnswers()
  const [station, setStation] = useState(() => getLocalState().station ?? '')
  const [typing, setTyping] = useState(false)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const leaves = useMemo(() => leaveOptions(now), [now])
  // Une heure de départ passée entre-temps devient « maintenant ».
  const leave = leaves.includes(a.leave) ? a.leave : 'maintenant'
  const ideas = typing ? suggestStations(station).filter((s) => s.name !== station) : []

  const pick = (name: string) => {
    setStation(name)
    setTyping(false)
    setError(null)
  }
  const takeMyPosition = async () => {
    setError(null)
    setLocating(true)
    const r = await locate()
    setLocating(false)
    if (!r.ok) return setError(locateMessage(r.reason))
    const near = nearestStation(r.coords)
    if (near) pick(near.name)
    else setError('Aucune station près de toi. Écris-en une.')
  }
  const search = () => {
    const from = findStation(station)
    if (!from) return setError(station.trim() ? 'On ne trouve pas cette station. Choisis-la dans la liste.' : 'Dis d’où tu pars.')
    Keyboard.dismiss()
    pick(from.name)
    saveStation(from.name)
    setAnswers({ leave })
    router.push({ pathname: '/trois-choix/resultats', params: { depart: from.slug, t: String(Date.now()) } })
  }

  return (
    <View style={styles.screen}>
      <TopBar />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: GUTTER, paddingTop: 10, paddingBottom: insets.bottom + 24 }}>
        <T v="title1" accessibilityRole="header">
          {'Ce soir,\non fait quoi ?'}
        </T>
        <T v="small" style={{ marginTop: 8 }}>
          Trois idées qui tiennent dans ta soirée. Pas trente.
        </T>

        <View style={styles.block}>
          <T v="bodyStrong">Je pars de</T>
          <View style={styles.from}>
            <TextInput
              value={station}
              onChangeText={(v) => {
                setStation(v)
                setTyping(true)
                setError(null)
              }}
              onSubmitEditing={() => {
                const s = findStation(station)
                if (s) pick(s.name)
              }}
              placeholder="Une station : République"
              placeholderTextColor={colors.faint}
              style={styles.input}
              autoCorrect={false}
              returnKeyType="done"
              keyboardAppearance="dark"
              accessibilityLabel="Je pars de"
              selectTextOnFocus
            />
            <Pressable accessibilityRole="button" accessibilityLabel="Prendre la station la plus proche de moi" disabled={locating} onPress={() => void takeMyPosition()} style={({ pressed }) => [styles.locate, { opacity: pressed ? 0.8 : 1 }]}>
              {locating ? <ActivityIndicator color={colors.text} /> : <LocateFixed size={20} color={colors.text} />}
            </Pressable>
          </View>
          {ideas.length ? (
            <View style={styles.ideas}>
              {ideas.map((s, i) => (
                <Pressable
                  key={s.slug}
                  accessibilityRole="button"
                  accessibilityLabel={`Partir de ${s.name}`}
                  onPress={() => {
                    Keyboard.dismiss()
                    pick(s.name)
                  }}
                  style={({ pressed }) => [styles.idea, i > 0 && styles.sep, pressed && { backgroundColor: colors.surface2 }]}>
                  <T v="body" style={{ color: colors.text }} numberOfLines={1}>
                    {s.name}
                  </T>
                </Pressable>
              ))}
            </View>
          ) : null}
          {error ? (
            <T v="small" accessibilityRole="alert" style={{ color: colors.error, marginTop: 8 }}>
              {error}
            </T>
          ) : null}
        </View>

        <View style={[styles.block, styles.two]}>
          <Choice label="On part à" value={leave} options={leaves.map((t) => ({ value: t, label: leaveLabel(t) }))} onChange={(v) => setAnswers({ leave: v })} />
          <Choice label="On est" value={a.people} options={PEOPLE.map((n) => ({ value: n as number, label: String(n) }))} onChange={(v) => setAnswers({ people: v })} />
        </View>
        <Pills label="Budget par personne" options={EVENING_BUDGETS} value={a.budget} onChange={(budget) => setAnswers({ budget })} />
        <Pills label="Rentrés avant" options={BACK_TIMES} value={a.back} onChange={(back) => setAnswers({ back })} />

        <Button label="Trouver trois sorties" kind="light" onPress={search} style={{ marginTop: 26, borderRadius: radius.full }} />
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  block: { marginTop: 20 },
  from: { flexDirection: 'row', gap: 8, marginTop: 8 },
  input: { flex: 1, minHeight: 48, paddingHorizontal: 16, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.field, fontFamily: fonts.regular, fontSize: 16, color: colors.text },
  locate: { width: 48, minHeight: 48, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.field, alignItems: 'center', justifyContent: 'center' },
  ideas: { marginTop: 6, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.surface, overflow: 'hidden' },
  idea: { minHeight: 46, paddingHorizontal: 16, justifyContent: 'center' },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  two: { flexDirection: 'row', gap: 12 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
})
