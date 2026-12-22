/**
 * Notifications : alertes artistes (nouvelle date, billetterie, veille d'un
 * « J'y vais ») et Drop du lundi. La permission n'est demandée qu'après un
 * geste du membre (suivre un artiste, activer les alertes), jamais au lancement.
 */
import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import * as Device from 'expo-device'
import Constants from 'expo-constants'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router } from 'expo-router'
import { api, ApiError } from './api'
import { appRouteForWebPath } from './links'
import { markPushAsked } from './local-store'
import { track } from './analytics'
import { showToast } from './toast'

const TOKEN_KEY = 'paname-push-token'

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
})

export async function setupAndroidChannels() {
  if (Platform.OS !== 'android') return
  await Notifications.setNotificationChannelAsync('alertes', {
    name: 'Alertes concerts',
    description: 'Nouvelles dates, ouverture de billetterie, rappel la veille',
    // eslint-disable-next-line import/namespace -- enum réexporté par `export *`, que la règle ne suit pas (tsc le valide)
    importance: Notifications.AndroidImportance.HIGH,
  })
  await Notifications.setNotificationChannelAsync('drop', {
    name: 'Drop du lundi',
    description: 'Tes 5 idées de la semaine',
    // eslint-disable-next-line import/namespace -- enum réexporté par `export *`, que la règle ne suit pas (tsc le valide)
    importance: Notifications.AndroidImportance.DEFAULT,
  })
}

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId
}

export type PushStatus = 'granted' | 'denied' | 'undetermined' | 'unavailable'

export async function pushStatus(): Promise<PushStatus> {
  if (!Device.isDevice) return 'unavailable'
  const { status } = await Notifications.getPermissionsAsync()
  return status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined'
}

/** Étape où l'inscription a échoué : la seule façon de savoir quoi réparer. */
export type PushStep = 'permission' | 'project' | 'token' | 'server' | 'storage'

const STEP_MESSAGE: Record<PushStep, string> = {
  permission: 'Ton téléphone n’a pas pu demander l’autorisation. Réessaie dans un instant.',
  project: 'Cette version de l’appli ne peut pas recevoir de notifications. Mets-la à jour, puis réessaie.',
  token: 'Ton téléphone n’a pas pu s’inscrire aux notifications. Vérifie ta connexion, puis réessaie.',
  server: 'Notre serveur n’a pas pu enregistrer ton téléphone. Réessaie dans un instant.',
  storage: 'Les notifications n’ont pas pu être activées. Réessaie dans un instant.',
}

export class PushError extends Error {
  constructor(
    public step: PushStep,
    message = STEP_MESSAGE[step]
  ) {
    super(message)
  }
}

/** Au-delà, on considère que le système ne répondra pas (Apple ou Google injoignable). */
const TOKEN_TIMEOUT = 20_000

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`sans réponse après ${ms / 1000} s`)), ms)
  })
  return Promise.race([p, late]).finally(() => clearTimeout(timer))
}

/** Lance une étape ; un échec est mesuré (étape + raison) puis remonté, jamais avalé. */
async function runStep<T>(step: PushStep, origin: 'enable' | 'refresh', fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    const status = err instanceof ApiError ? err.status : null
    track('push_error', { step, origin, status, platform: Platform.OS, message: reason.replace(/Expo(nent)?PushToken\[[^\]]*\]/g, '[jeton]').slice(0, 180) })
    throw new PushError(step, status === 0 || status === 401 ? reason : undefined)
  }
}

/** Jeton Expo de l'appareil → serveur → téléphone (preuve que l'inscription a abouti). */
async function register(origin: 'enable' | 'refresh', enable: boolean) {
  const id = await runStep('project', origin, async () => {
    const value = projectId()
    if (!value) throw new Error('projectId absent')
    return value
  })
  const token = await runStep('token', origin, async () => (await withTimeout(Notifications.getExpoPushTokenAsync({ projectId: id }), TOKEN_TIMEOUT)).data)
  // `enable: true` : seul un geste du membre active le push côté serveur.
  await runStep('server', origin, () =>
    api('/api/v1/push', { method: 'POST', body: { token, platform: Platform.OS === 'ios' ? 'ios' : 'android', ...(enable ? { enable: true } : {}) } })
  )
  await runStep('storage', origin, () => AsyncStorage.setItem(TOKEN_KEY, token))
}

/** Cet appareil est-il inscrit chez nous ? (autorisé sur le téléphone ne suffit pas) */
export async function pushRegistered(): Promise<boolean> {
  return (await AsyncStorage.getItem(TOKEN_KEY).catch(() => null)) != null
}

/**
 * Demande l'accord (si besoin), récupère le jeton et l'inscrit côté serveur.
 * Renvoie l'état final, ou lève une PushError dont le message se montre tel quel.
 * Nécessite d'être connecté (le jeton est lié au membre).
 */
export async function enablePush(): Promise<PushStatus> {
  markPushAsked()
  if (!Device.isDevice) return 'unavailable'
  const status = await runStep('permission', 'enable', async () => {
    await setupAndroidChannels()
    const current = (await Notifications.getPermissionsAsync()).status
    return current === 'granted' ? current : (await Notifications.requestPermissionsAsync()).status
  })
  if (status !== 'granted') {
    track('push_denied')
    return 'denied'
  }
  await register('enable', true)
  track('push_enabled')
  return 'granted'
}

/** Même chose, avec un message à l'écran dans tous les cas. Ne lève jamais. */
export async function enablePushWithMessage(): Promise<PushStatus> {
  try {
    const status = await enablePush()
    showToast(
      status === 'granted'
        ? 'C’est activé : tes alertes arrivent sur ce téléphone.'
        : status === 'denied'
          ? 'Notifications refusées : tu peux les autoriser dans les Réglages du téléphone.'
          : 'Les notifications ne sont pas disponibles sur cet appareil.',
      5000
    )
    return status
  } catch (err) {
    showToast(err instanceof PushError ? err.message : 'Les notifications n’ont pas pu être activées. Réessaie dans un instant.', 6000)
    return pushStatus().catch(() => 'undetermined' as const)
  }
}

/** Réinscrit le jeton à chaque lancement connecté (il peut changer), sans rien demander. */
export async function refreshPushToken(): Promise<void> {
  if ((await pushStatus()) !== 'granted') return
  await register('refresh', false)
}

const PENDING_KEY = 'paname-push-unregister'

/**
 * À la déconnexion : le serveur oublie cet appareil. Hors ligne, le jeton est
 * gardé et l'oubli rejoué au prochain lancement (flushPendingUnregister) :
 * un téléphone ne garde jamais les alertes d'un membre déconnecté.
 */
export async function unregisterPush(): Promise<void> {
  const token = await AsyncStorage.getItem(TOKEN_KEY)
  if (!token) return
  await AsyncStorage.removeItem(TOKEN_KEY)
  try {
    await api('/api/v1/push', { method: 'DELETE', body: { token } })
  } catch {
    await AsyncStorage.setItem(PENDING_KEY, token)
  }
}

export async function flushPendingUnregister(): Promise<void> {
  const token = await AsyncStorage.getItem(PENDING_KEY)
  if (!token) return
  try {
    await api('/api/v1/push', { method: 'DELETE', body: { token } })
    await AsyncStorage.removeItem(PENDING_KEY)
  } catch {}
}

/** Ouvre l'écran d'une notification touchée (url = chemin du site). */
export function openNotification(response: Notifications.NotificationResponse | null | undefined) {
  const data = response?.notification.request.content.data as { url?: string; kind?: string } | undefined
  if (!data?.url) return
  const route = appRouteForWebPath(data.url)
  track('push_open', { kind: data.kind ?? null })
  if (route) router.push(route)
}
