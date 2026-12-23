/**
 * Mes goûts : ce qui nourrit « Pour toi » et la lettre Paname.
 *   - au premier lancement (?debut=1) : 3 petites étapes, qu'on peut passer ;
 *   - depuis les réglages et l'accueil : tout sur une page.
 * Sans compte, les goûts restent sur le téléphone ; ils ne valent jamais accord
 * pour la lettre, qui a son propre interrupteur dans les réglages.
 */
import { useState } from 'react'
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ARRONDISSEMENTS, BUDGETS, CATEGORIES, EMPTY_TASTES, GENRES, MUSIC_CATEGORIES, type Tastes } from '@/shared'
import { useSession } from '@/lib/auth'
import { useLetter, useSaveTastes } from '@/lib/queries'
import { useLocalState } from '@/lib/local-store'
import { track } from '@/lib/analytics'
import { showToast } from '@/lib/toast'
import { Button, Chip, Loading, T } from '@/components/ui'
import { colors, fonts, GUTTER, HIT, radius } from '@/theme'

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
const likesMusic = (t: Tastes) => t.categories.some((c) => MUSIC_CATEGORIES.includes(c))

type Edit = { t: Tastes; set: (next: Partial<Tastes>) => void }

function Block({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 28 }}>
      <T v="title3" accessibilityRole="header">
        {title}
      </T>
      {hint ? (
        <T v="small" style={{ marginTop: 2 }}>
          {hint}
        </T>
      ) : null}
      <View style={styles.chips}>{children}</View>
    </View>
  )
}

function What({ t, set }: Edit) {
  return (
    <>
      <Block title="Ce que tu aimes" hint="Rien de coché : on te propose de tout.">
        {CATEGORIES.map((c) => (
          <Chip key={c.slug} label={c.plural} active={t.categories.includes(c.slug)} onPress={() => set({ categories: toggle(t.categories, c.slug) })} />
        ))}
      </Block>
      {likesMusic(t) ? (
        <Block title="Et côté musique ?">
          {GENRES.map((g) => (
            <Chip key={g.slug} label={g.label} active={t.genres.includes(g.slug)} onPress={() => set({ genres: toggle(t.genres, g.slug) })} />
          ))}
        </Block>
      ) : null}
    </>
  )
}

function Where({ t, set }: Edit) {
  return (
    <>
      <View style={styles.family}>
        <View style={{ flex: 1 }}>
          <Text style={styles.familyLabel}>Avec des enfants</Text>
          <T v="small">Ajoute aussi des sorties en famille.</T>
        </View>
        <Switch value={t.family} onValueChange={(family) => set({ family })} trackColor={{ true: colors.accent, false: colors.line2 }} accessibilityLabel="Ajouter des sorties en famille" />
      </View>
      <Block title="Tes quartiers" hint="Rien de coché : tout Paris.">
        {ARRONDISSEMENTS.map((a) => (
          <Chip key={a} label={a} active={t.zones.includes(a)} onPress={() => set({ zones: toggle(t.zones, a) })} />
        ))}
      </Block>
    </>
  )
}

function Price({ t, set }: Edit) {
  return (
    <Block title="Ton budget par sortie">
      {BUDGETS.map((b) => (
        <Chip key={b.value} label={b.label} active={t.budget === b.value} onPress={() => set({ budget: b.value })} />
      ))}
    </Block>
  )
}

const STEPS = [
  { title: 'Qu’est-ce qui te fait sortir ?', Body: What },
  { title: 'Avec qui, et où ?', Body: Where },
  { title: 'Et le budget ?', Body: Price },
]

const close = () => (router.canGoBack() ? router.back() : router.replace('/'))

function Editor({ initial, first }: { initial: Tastes; first: boolean }) {
  const insets = useSafeAreaInsets()
  const save = useSaveTastes()
  const [t, setT] = useState(initial)
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)
  const set = (next: Partial<Tastes>) => setT((x) => ({ ...x, ...next }))

  const finish = async () => {
    setBusy(true)
    // Un style de musique n'a de sens qu'avec des concerts, festivals ou soirées.
    await save(likesMusic(t) ? t : { ...t, genres: [] })
    setBusy(false)
    showToast('C’est noté : « Pour toi » suit tes goûts.')
    close()
  }
  const skip = () => {
    track('tastes_skipped', { step: step + 1 })
    close()
  }

  const current = STEPS[step]
  const last = step === STEPS.length - 1

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView key={step} contentContainerStyle={{ paddingHorizontal: GUTTER, paddingTop: 20, paddingBottom: 32 }}>
        {first ? (
          <>
            <T v="micro">
              Étape {step + 1} sur {STEPS.length}
            </T>
            <T v="title1" accessibilityRole="header" style={{ marginTop: 6 }}>
              {current.title}
            </T>
            <current.Body t={t} set={set} />
            {last ? (
              <T v="small" style={{ marginTop: 28 }}>
                Tu pourras tout changer dans les réglages, et y activer la lettre Paname pour recevoir tes sorties chaque semaine par e-mail.
              </T>
            ) : null}
          </>
        ) : (
          <>
            <T v="small">Ils servent à « Pour toi » et à la lettre Paname, si tu la reçois.</T>
            <What t={t} set={set} />
            <Where t={t} set={set} />
            <Price t={t} set={set} />
          </>
        )}
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: insets.bottom + 12 }]}>
        {first ? (
          <Button label={step === 0 ? 'Passer' : 'Retour'} kind="ghost" disabled={busy} onPress={step === 0 ? skip : () => setStep(step - 1)} />
        ) : (
          <Button label="Tout effacer" kind="ghost" disabled={busy} onPress={() => setT(EMPTY_TASTES)} />
        )}
        <Button label={first && !last ? 'Continuer' : first ? 'Voir mes sorties' : 'Enregistrer'} loading={busy} style={{ flex: 1 }} onPress={first && !last ? () => setStep(step + 1) : () => void finish()} />
      </View>
    </View>
  )
}

export default function Gouts() {
  const { debut } = useLocalSearchParams<{ debut?: string }>()
  const session = useSession()
  const letter = useLetter()
  const local = useLocalState((s) => s.tastes)
  const first = debut === '1'
  return (
    <>
      <Stack.Screen options={{ title: first ? 'Bienvenue' : 'Mes goûts' }} />
      {session && letter.isLoading ? <Loading /> : <Editor initial={local ?? letter.data?.tastes ?? EMPTY_TASTES} first={first} />}
    </>
  )
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  family: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 28, padding: 14, minHeight: HIT, borderRadius: radius.lg, backgroundColor: colors.surface },
  familyLabel: { fontFamily: fonts.semibold, fontSize: 16, color: colors.text },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: GUTTER, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, backgroundColor: colors.bg },
})
