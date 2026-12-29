/**
 * Réglages : notifications et alertes, compte (déconnexion, suppression
 * définitive, exigée par Apple et Google), confidentialité, contact.
 */
import { useCallback, useEffect, useState } from 'react'
import { Alert, AppState, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { router } from 'expo-router'
import * as Application from 'expo-application'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronRight } from 'lucide-react-native'
import { useAuth } from '@/lib/auth'
import { cleanFrequency, frequencyMeta, hasTastes, tastesSummary, type LetterResponse } from '@/shared'
import { useLetter, useMe, useNewServer, useUpdateAlerts, useUpdateLetter } from '@/lib/queries'
import { useLocalState } from '@/lib/local-store'
import { enablePushWithMessage, pushRegistered, pushStatus, type PushStatus } from '@/lib/push'
import { openWeb, resetCalendar, subscribeCalendar } from '@/lib/actions'
import { errorMessage } from '@/lib/api'
import { CONTACT_EMAIL } from '@/lib/config'
import { Button, Notice, T } from '@/components/ui'
import { colors, fonts, GUTTER, radius } from '@/theme'

type AlertKey = 'pushEnabled' | 'emailEnabled' | 'notifyNewDate' | 'notifyOnSale' | 'notifyReminder' | 'notifyDrop'

const TOGGLES: Array<{ key: AlertKey; label: string; hint: string }> = [
  { key: 'pushEnabled', label: 'Notifications sur ce téléphone', hint: 'Les alertes arrivent ici' },
  { key: 'emailEnabled', label: 'Alertes par e-mail', hint: 'Un e-mail groupé, désinscription en un clic' },
  { key: 'notifyNewDate', label: 'Nouvelle date', hint: 'Un artiste suivi annonce une date à Paris' },
  { key: 'notifyOnSale', label: 'Ouverture de la billetterie', hint: 'Pour ne pas rater les places' },
  { key: 'notifyReminder', label: 'Rappel la veille', hint: 'Pour tes « J’y vais »' },
  { key: 'notifyDrop', label: 'Les idées du lundi', hint: 'Une notification le lundi matin pour préparer ta semaine' },
]

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 28 }}>
      <T v="kicker" style={{ paddingHorizontal: GUTTER, marginBottom: 8 }}>
        {title}
      </T>
      <View style={styles.group}>{children}</View>
    </View>
  )
}

const DAY_FMT = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' })

/** Où en est la lettre, en une phrase. */
function letterHint(l: LetterResponse): string {
  const to = l.email ? ` à ${l.email}` : ''
  // Un serveur d'avant la fréquence ne la dit pas : il n'envoie qu'une fois par semaine.
  if (l.status === 'active') return `${frequencyMeta(cleanFrequency(l.frequency)).label}${to}`
  if (l.status === 'pending') return `À confirmer : ouvre l’e-mail envoyé${to}`
  if (l.status === 'paused') return l.pausedUntil ? `En pause jusqu’au ${DAY_FMT.format(new Date(l.pausedUntil))}` : 'En pause'
  return 'Par e-mail, les sorties à venir qui te ressemblent. Désinscription en un clic.'
}

function LinkRow({ label, hint, onPress, danger }: { label: string; hint?: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.label, danger && { color: colors.error }]}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <ChevronRight size={18} color={colors.textMuted} />
    </Pressable>
  )
}

export default function Reglages() {
  const insets = useSafeAreaInsets()
  const auth = useAuth()
  const me = useMe()
  const update = useUpdateAlerts()
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [busy, setBusy] = useState(false)

  const [registered, setRegistered] = useState(false)
  const newServer = useNewServer()
  const letter = useLetter()
  const updateLetter = useUpdateLetter()
  const localTastes = useLocalState((s) => s.tastes)

  const readPush = useCallback(async () => {
    const [s, r] = await Promise.all([pushStatus(), pushRegistered()])
    setStatus(s)
    setRegistered(r)
  }, [])
  // Relu au retour des Réglages du téléphone : c'est là qu'on les autorise.
  useEffect(() => {
    pushStatus().then(setStatus).catch(() => {})
    pushRegistered().then(setRegistered)
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') readPush().catch(() => {})
    })
    return () => sub.remove()
  }, [readPush])

  const alerts = me.data?.alerts
  const turnOnPush = async () => {
    setBusy(true)
    await enablePushWithMessage()
    await readPush().catch(() => {})
    void me.refetch()
    setBusy(false)
  }
  /** Les alertes arrivent vraiment ici : autorisées, inscrites et activées. */
  const pushReady = status === 'granted' && registered

  const confirmReset = () => {
    Alert.alert('Changer l’adresse de ton agenda ?', 'L’ancienne adresse cessera de marcher partout où tu l’as ajoutée.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Changer', style: 'destructive', onPress: () => void resetCalendar() },
    ])
  }
  const tastes = localTastes ?? letter.data?.tastes
  const tastesHint = tastes && hasTastes(tastes) ? tastesSummary(tastes) : 'Dis-nous ce que tu aimes'
  const letterOn = letter.data ? ['active', 'pending', 'paused'].includes(letter.data.status) : false

  const confirmDelete = () => {
    Alert.alert(
      'Supprimer ton compte ?',
      'Ton compte et toutes tes données (sorties gardées, suivis, alertes) seront supprimés définitivement. Ce n’est pas réversible.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Supprimer définitivement',
          style: 'destructive',
          onPress: async () => {
            try {
              await auth.deleteAccount()
              Alert.alert('Compte supprimé', 'Ton compte et tes données ont été supprimés.')
              router.replace('/')
            } catch (err) {
              Alert.alert('Suppression impossible', errorMessage(err))
            }
          },
        },
      ]
    )
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.paper }} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
      {auth.session ? (
        <>
          <Group title="Notifications">
            {status == null || pushReady ? null : (
              <View style={[styles.row, { flexDirection: 'column', alignItems: 'flex-start', gap: 10 }]}>
                <T v="small">
                  {status === 'denied'
                    ? 'Les notifications de Paname Club sont coupées dans les Réglages du téléphone.'
                    : status === 'unavailable'
                      ? 'Les notifications ne sont pas disponibles sur cet appareil.'
                      : status === 'granted'
                        ? 'Ton téléphone autorise les notifications, mais il n’est pas encore inscrit chez nous : rien ne peut arriver ici.'
                      : 'Active les notifications pour recevoir tes alertes concerts et les idées du lundi.'}
                </T>
                {status === 'denied' ? (
                  <Button label="Ouvrir les Réglages" kind="secondary" compact onPress={() => Linking.openSettings()} />
                ) : status !== 'unavailable' ? (
                  <Button label={status === 'granted' ? 'Réessayer' : 'Activer les notifications'} compact loading={busy} onPress={turnOnPush} />
                ) : null}
              </View>
            )}
            {alerts
              ? TOGGLES.map((t) => (
                  <View key={t.key} style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>{t.label}</Text>
                      <Text style={styles.hint}>{t.hint}</Text>
                    </View>
                    <Switch
                      value={t.key === 'pushEnabled' ? alerts.pushEnabled && pushReady : alerts[t.key]}
                      disabled={t.key === 'pushEnabled' && (busy || status === 'unavailable')}
                      // Allumer « sur ce téléphone » doit inscrire ce téléphone, pas seulement changer un réglage.
                      onValueChange={(value) => (t.key === 'pushEnabled' && value ? void turnOnPush() : update.mutate({ [t.key]: value }))}
                      trackColor={{ true: colors.accent, false: colors.border }}
                      accessibilityLabel={t.label}
                    />
                  </View>
                ))
              : null}
            {update.isError ? <Notice text={errorMessage(update.error)} tone="error" /> : null}
          </Group>

          {letter.data ? (
            <Group title="La lettre Paname">
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>La lettre Paname</Text>
                  <Text style={styles.hint}>{letterHint(letter.data)}</Text>
                </View>
                <Switch
                  value={updateLetter.isPending && updateLetter.variables.subscribe != null ? updateLetter.variables.subscribe : letterOn}
                  disabled={updateLetter.isPending}
                  onValueChange={(subscribe) => updateLetter.mutate({ subscribe })}
                  trackColor={{ true: colors.accent, false: colors.border }}
                  accessibilityLabel="Recevoir la lettre Paname par e-mail"
                />
              </View>
              {letter.data.status === 'paused' ? <LinkRow label="Reprendre la lettre" onPress={() => updateLetter.mutate({ subscribe: true })} /> : null}
              <LinkRow label="Mes goûts" hint={tastesHint} onPress={() => router.push('/gouts')} />
              {updateLetter.isError ? <Notice text={errorMessage(updateLetter.error)} tone="error" /> : null}
            </Group>
          ) : null}

          {newServer ? (
            <Group title="Mon agenda">
              <LinkRow label="Mettre mes sorties dans mon agenda" hint="Tenu à jour tout seul" onPress={() => void subscribeCalendar()} />
              <LinkRow label="Changer l’adresse de mon agenda" hint="Si tu l’as partagée par erreur" onPress={confirmReset} />
            </Group>
          ) : null}

          <Group title="Compte">
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{me.data?.email ?? auth.session.user.email}</Text>
                <Text style={styles.hint}>
                  Connecté avec{' '}
                  {(me.data?.providers ?? []).map((p) => (p === 'apple' ? 'Apple' : p === 'google' ? 'Google' : 'e-mail')).join(', ') || 'e-mail'}
                </Text>
              </View>
            </View>
            <LinkRow label="Se déconnecter" onPress={() => auth.signOut().then(() => router.replace('/'))} />
            <LinkRow label="Supprimer mon compte" danger onPress={confirmDelete} />
          </Group>
        </>
      ) : (
        <View style={{ paddingHorizontal: GUTTER, paddingTop: 20 }}>
          <T v="small">Connecte-toi pour régler tes alertes et tes notifications.</T>
          <Button label="Me connecter" style={{ marginTop: 12, alignSelf: 'flex-start' }} compact onPress={() => router.push('/connexion')} />
        </View>
      )}

      {!auth.session && newServer ? (
        <Group title="La lettre Paname">
          <LinkRow label="Mes goûts" hint={tastesHint} onPress={() => router.push('/gouts')} />
          <LinkRow label="Recevoir la lettre" hint="Chaque semaine, les sorties qui te ressemblent" onPress={() => router.push({ pathname: '/connexion', params: { raison: 'lettre' } })} />
          <LinkRow label="La recevoir sans compte" hint="Inscription sur panameclub.fr" onPress={() => openWeb('https://www.panameclub.fr/newsletter')} />
        </Group>
      ) : null}

      <Group title="À propos">
        <LinkRow label="Politique de confidentialité" onPress={() => openWeb('https://www.panameclub.fr/confidentialite')} />
        <LinkRow label="Mentions légales" onPress={() => openWeb('https://www.panameclub.fr/mentions-legales')} />
        <LinkRow label="Nous écrire" onPress={() => Linking.openURL(`mailto:${CONTACT_EMAIL}`)} />
        {!auth.session ? <LinkRow label="Supprimer un compte" onPress={() => openWeb('https://www.panameclub.fr/suppression-compte')} /> : null}
      </Group>

      <T v="caption" style={{ textAlign: 'center', marginTop: 24 }}>
        Paname Club {Application.nativeApplicationVersion ?? ''} · édité par JUNO
      </T>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  group: { marginHorizontal: GUTTER, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  label: { fontFamily: fonts.semibold, fontSize: 16, color: colors.ink },
  hint: { fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary, marginTop: 1 },
})
