/**
 * Compte les ouvertures de l'appli (apps/web/src/lib/mesure.ts). Part vers le site : le
 * système et la version, rien d'autre. Aucun identifiant, rien n'est écrit sur le téléphone.
 */
import { AppState, Platform } from 'react-native'
import * as Application from 'expo-application'
import { API_URL } from './config'

/** Revenir après une demi-heure d'absence compte comme une nouvelle ouverture. */
const ABSENCE = 30 * 60_000

/** Heure du passage en arrière-plan ; 0 avant la première ouverture, `null` tant que l'appli est à l'écran. */
let partie: number | null = 0

function signaler() {
  if (__DEV__) return
  const corps = JSON.stringify({ systeme: Platform.OS, version: Application.nativeApplicationVersion })
  fetch(`${API_URL}/api/mesure/appli`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: corps }).catch(() => {})
}

function changer(etat: string | null | undefined) {
  if (etat === 'background') partie ??= Date.now()
  if (etat !== 'active' || partie === null) return
  if (Date.now() - partie >= ABSENCE) signaler()
  partie = null
}

/** À appeler une fois, au chargement de l'appli. Lancée en arrière-plan par le système, elle ne compte pas. */
export function suivreOuvertures() {
  AppState.addEventListener('change', changer)
  changer(AppState.currentState)
}
