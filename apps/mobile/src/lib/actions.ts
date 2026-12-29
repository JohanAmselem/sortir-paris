/**
 * Gestes natifs d'une fiche : billetterie (navigateur intégré), calendrier
 * (formulaire du système, sans autorisation large), itinéraire, partage.
 */
import { Linking, Platform, Share } from 'react-native'
import * as WebBrowser from 'expo-web-browser'
import * as CalendarLegacy from 'expo-calendar/legacy'
import { colors } from '@/theme'
import type { CalendarResponse } from '@/shared'
import { api, ApiError, errorMessage } from './api'
import { track } from './analytics'
import { compterGeste } from './ouverture'
import { showToast } from './toast'

export async function openBooking(url: string, source?: string) {
  let domain: string | null = null
  try {
    domain = new URL(url).hostname.replace(/^www\./, '')
  } catch {}
  track('outbound_click', { domain, source: source ?? null })
  await WebBrowser.openBrowserAsync(url, {
    controlsColor: colors.accent,
    toolbarColor: colors.paper,
    presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
    dismissButtonStyle: 'close',
  }).catch(() => Linking.openURL(url))
}

export async function openWeb(url: string) {
  await WebBrowser.openBrowserAsync(url, { controlsColor: colors.accent, dismissButtonStyle: 'close' }).catch(() => Linking.openURL(url))
}

/**
 * Ajout au calendrier par le formulaire du système. Heure inconnue ou longue
 * série (expo de 3 mois) : un événement « journée entière » sur le jour choisi,
 * jamais une heure inventée ni un événement de 3 mois.
 */
export async function addToCalendar(input: {
  title: string
  start: Date
  end: Date | null
  allDay?: boolean
  location?: string | null
  url?: string
  notes?: string | null
}) {
  track('calendar_add')
  const end = input.allDay ? input.start : input.end && input.end > input.start ? input.end : new Date(input.start.getTime() + 2 * 3600_000)
  try {
    await CalendarLegacy.createEventInCalendarAsync({
      title: input.title,
      startDate: input.start,
      endDate: end,
      allDay: input.allDay || undefined,
      location: input.location ?? undefined,
      url: input.url,
      notes: [input.notes, input.url].filter(Boolean).join('\n\n') || undefined,
      timeZone: 'Europe/Paris',
    })
    return true
  } catch {
    return false
  }
}

export function openDirections(input: { lat: number | null; lng: number | null; name: string; address?: string | null }) {
  track('directions')
  const label = encodeURIComponent(input.name)
  const query = input.lat != null && input.lng != null ? `${input.lat},${input.lng}` : encodeURIComponent([input.name, input.address, 'Paris'].filter(Boolean).join(', '))
  const url = Platform.select({
    ios: `https://maps.apple.com/?daddr=${query}&q=${label}`,
    default: input.lat != null ? `geo:0,0?q=${query}(${label})` : `https://www.google.com/maps/search/?api=1&query=${query}`,
  })
  Linking.openURL(url).catch(() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${query}`))
}

/** `text` : le titre, ou pour une sortie le titre, la date complète, le lieu et le prix. */
export async function shareLink(text: string, url: string) {
  track('share')
  compterGeste('partage_prepare', url)
  await Share.share(Platform.OS === 'ios' ? { message: text, url } : { message: `${text}\n${url}` }).catch(() => {})
}

/** Message prêt (il contient déjà l'adresse) : la feuille de partage du téléphone. */
export async function shareInvite(message: string) {
  track('invite_share')
  compterGeste('partage_prepare', message)
  await Share.share({ message }).catch(() => {})
}

/**
 * « Mes sorties » dans l'agenda du téléphone, tenu à jour tout seul : abonnement
 * webcal sur iPhone, page d'ajout de Google Agenda sur Android.
 */
export async function subscribeCalendar() {
  try {
    const feed = await api<CalendarResponse>('/api/v2/calendar')
    track('calendar_feed')
    if (Platform.OS === 'ios') await Linking.openURL(feed.webcalUrl)
    else await openWeb(feed.googleUrl)
  } catch (err) {
    showToast(err instanceof ApiError ? err.message : 'Impossible d’ouvrir ton agenda.')
  }
}

/** Nouvelle adresse d'agenda : l'ancienne cesse de marcher partout. */
export async function resetCalendar(): Promise<boolean> {
  try {
    await api<CalendarResponse>('/api/v2/calendar', { method: 'DELETE' })
    showToast('Ancienne adresse coupée. Ajoute de nouveau tes sorties à ton agenda.', 5000)
    return true
  } catch (err) {
    showToast(errorMessage(err))
    return false
  }
}
