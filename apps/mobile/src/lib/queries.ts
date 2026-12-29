/**
 * Accès aux données de l'appli (TanStack Query). Clés : [famille, …paramètres].
 * Les familles 'home2', 'meta', 'event', 'venue', 'me', 'for-you', 'deadlines' sont gardées
 * hors-ligne (lib/query.tsx).
 */
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as Haptics from 'expo-haptics'
import { tastesToParams } from '@/shared'
import type {
  AgendaResponse,
  CardEvent,
  DeadlinesResponse,
  ForYouResponse,
  InviteResponse,
  PollResponse,
  InvitesResponse,
  LetterResponse,
  SoonResponse,
  Tastes,
  EveningResponse,
  EventPage,
  HomeV2Response,
  HomeWhen,
  EventResponse,
  MapRows,
  MeResponse,
  MetaResponse,
  VenueResponse,
  WorkResponse,
} from '@/shared'
import { api, ApiError, errorMessage } from './api'
import { showToast } from './toast'
import { useSession } from './auth'
import { deviceKey, firstTime, saveLocalTastes, toggleLocalSave, useLocalState } from './local-store'
import { pushRegistered } from './push'
import { track } from './analytics'
import { compterGeste } from './ouverture'
import type {
  ArtistDate,
  ArtistSuggestion,
  AttendanceInfo,
  FollowState,
  GamificationResult,
  MapResponse,
  Suggestions,
} from './types'

// ── Lecture ─────────────────────────────────────────────────────────────

export const useMeta = () => useQuery({ queryKey: ['meta'], queryFn: () => api<MetaResponse>('/api/v1/meta'), staleTime: 24 * 3600_000 })

/** Accueil 2.0 : notre choix pour la fenêtre choisie, envies, week-end, grosses dates, expos. */
export const useHomeV2 = (when: HomeWhen, coords: { lat: number; lng: number } | null = null) =>
  useQuery({
    queryKey: ['home2', when, coords ? `${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}` : null],
    queryFn: () => {
      const sp = new URLSearchParams({ when })
      if (coords) {
        sp.set('lat', coords.lat.toFixed(4))
        sp.set('lng', coords.lng.toFixed(4))
      }
      return api<HomeV2Response>(`/api/v2/home?${sp.toString()}`, { timeoutMs: 25_000 })
    },
    placeholderData: keepPreviousData,
  })

/**
 * L'Agenda : tout ce qui vient, trié par date, page après page sans limite
 * (curseur), ou par distance (décalage) quand on cherche près de soi.
 */
export function useAgenda(params: string) {
  return useInfiniteQuery({
    queryKey: ['agenda', params],
    initialPageParam: { cursor: null as string | null, offset: 0, q: undefined as string | undefined },
    queryFn: ({ pageParam }) => {
      const sp = new URLSearchParams(params)
      // L'appli sait dire « Résultats pour « concert » » : le serveur peut corriger et proposer.
      sp.set('explain', '1')
      if (pageParam.q) sp.set('q', pageParam.q)
      if (pageParam.cursor) sp.set('cursor', pageParam.cursor)
      if (pageParam.offset) sp.set('offset', String(pageParam.offset))
      return api<AgendaResponse>(`/api/v2/agenda?${sp.toString()}`, { timeoutMs: 20_000 })
    },
    getNextPageParam: (last, pages) => {
      // Un mot corrigé sur la première page le reste sur les suivantes.
      const q = pages[0]?.understood.corrected?.q
      return last.nextCursor ? { cursor: last.nextCursor, offset: 0, q } : last.nextOffset != null ? { cursor: null, offset: last.nextOffset, q } : undefined
    },
    placeholderData: keepPreviousData,
  })
}

/** Ce qui ferme bientôt, et les grandes dates dont la billetterie ouvre. */
export const useDeadlines = () =>
  useQuery({ queryKey: ['deadlines'], queryFn: () => api<DeadlinesResponse>('/api/v2/deadlines'), staleTime: 30 * 60_000, retry: false })

/**
 * Le serveur connaît-il les nouveautés (goûts, lettre, invitations, agenda) ?
 * Tant qu'il ne répond pas, l'appli ne montre aucun de ces boutons.
 */
export const useNewServer = () => useDeadlines().data != null

/**
 * « Pour toi » : goûts du compte (sans paramètre) ou goûts du téléphone. Des
 * goûts encore sur le téléphone passent toujours devant : ce sont les derniers choisis.
 */
export function useForYou() {
  const session = useSession()
  const tastes = useLocalState((s) => s.tastes)
  const params = tastes ? tastesToParams(tastes).toString() : ''
  return useQuery({
    queryKey: ['for-you', session?.user.id ?? 'anon', params],
    queryFn: () => api<ForYouResponse>(`/api/v2/for-you${params ? `?${params}` : ''}`),
    enabled: !!session || !!params,
    staleTime: 10 * 60_000,
    retry: false,
  })
}

/** Commence dans les 2 heures, autour de soi. */
export const useSoon = (coords: { lat: number; lng: number } | null) =>
  useQuery({
    queryKey: ['soon', coords ? `${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}` : null],
    queryFn: () => api<SoonResponse>(`/api/v2/soon?lat=${coords!.lat.toFixed(4)}&lng=${coords!.lng.toFixed(4)}`),
    enabled: !!coords,
    staleTime: 5 * 60_000,
    retry: false,
  })

export const useEvent = (slug: string) =>
  useQuery({ queryKey: ['event', slug], queryFn: () => api<EventResponse>(`/api/v1/events/${encodeURIComponent(slug)}`), enabled: !!slug })

export const useVenue = (slug: string) =>
  useQuery({ queryKey: ['venue', slug], queryFn: () => api<VenueResponse>(`/api/v1/venues/${encodeURIComponent(slug)}`), enabled: !!slug })

export const useWork = (slug: string, kind: 'work' | 'film') =>
  useQuery({ queryKey: ['work', kind, slug], queryFn: () => api<WorkResponse>(`/api/v1/works/${encodeURIComponent(slug)}?kind=${kind}`), enabled: !!slug })

/** Liste paginée, mêmes paramètres que les URL du site (?when=…&cat=…). */
export function useEventList(params: string, pageSize = 24) {
  return useInfiniteQuery({
    queryKey: ['events', params],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const sp = new URLSearchParams(params)
      sp.set('limit', String(pageSize))
      sp.set('offset', String(pageParam))
      return api<EventPage>(`/api/events?${sp.toString()}`)
    },
    getNextPageParam: (last, all) => (last.hasMore ? all.reduce((n, p) => n + p.events.length, 0) : undefined),
  })
}

export const useMapData = (params: string) =>
  useQuery({ queryKey: ['map', params], queryFn: () => api<MapResponse>(`/api/map?${params}`, { timeoutMs: 25_000 }), staleTime: 5 * 60_000 })

/** Les mêmes sorties que les points de la carte, une par ligne. Lues seulement quand la liste est ouverte. */
export const useMapRows = (params: string, wanted = true) =>
  useQuery({ queryKey: ['map-rows', params], queryFn: () => api<MapRows>(`/api/map/list?${params}`, { timeoutMs: 25_000 }), enabled: wanted, staleTime: 5 * 60_000 })

/**
 * « Trois idées pour ce soir » : mêmes réponses que le site. La station part, jamais la position.
 * Une recherche ne se recharge pas toute seule : les trois sorties ne changent pas sous les yeux.
 */
export const useEvening = (params: string, search: string, wanted: boolean) =>
  useQuery({
    queryKey: ['evening', search, params],
    queryFn: () => api<EveningResponse>(`/api/v2/evening?${params}`, { timeoutMs: 20_000 }),
    staleTime: Infinity,
    gcTime: 45 * 60_000,
    enabled: wanted,
  })

export const useSuggest = (q: string) =>
  useQuery({
    queryKey: ['suggest', q],
    queryFn: () => api<Suggestions>(`/api/suggest?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length >= 2,
    staleTime: 10 * 60_000,
    placeholderData: keepPreviousData,
  })

export const useMe = () => {
  const session = useSession()
  return useQuery({ queryKey: ['me', session?.user.id], queryFn: () => api<MeResponse>('/api/v1/me'), enabled: !!session })
}

export const useAttendance = (eventId: string | undefined) => {
  const session = useSession()
  return useQuery({
    queryKey: ['attendance', eventId, session?.user.id ?? 'anon'],
    queryFn: () => api<AttendanceInfo>(`/api/attendance?eventId=${eventId}`),
    enabled: !!eventId,
  })
}

export const useArtistFollow = (term: string | undefined) => {
  const session = useSession()
  return useQuery({
    queryKey: ['follow', 'artist', term, session?.user.id ?? 'anon'],
    queryFn: () => api<FollowState>(`/api/follows?term=${encodeURIComponent(term!)}`),
    enabled: !!term && !!session,
  })
}

export const useVenueFollow = (venueId: string | undefined) => {
  const session = useSession()
  return useQuery({
    queryKey: ['follow', 'venue', venueId, session?.user.id ?? 'anon'],
    queryFn: () => api<FollowState>(`/api/follows?venueId=${venueId}`),
    enabled: !!venueId && !!session,
  })
}

export const useArtistSuggest = (q: string) =>
  useQuery({
    queryKey: ['artist-suggest', q],
    queryFn: () => api<{ artists: ArtistSuggestion[] }>(`/api/artists/suggest?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length >= 2,
  })

export const useArtistDates = (key: string | undefined) =>
  useQuery({
    queryKey: ['artist-dates', key],
    queryFn: () => api<{ dates: ArtistDate[] }>(`/api/artists/${encodeURIComponent(key!)}/dates`),
    enabled: !!key,
  })

// ── Goûts, lettre, invitations, agenda du membre ─────────────────────────

export const useLetter = () => {
  const session = useSession()
  return useQuery({ queryKey: ['letter', session?.user.id], queryFn: () => api<LetterResponse>('/api/v2/letter'), enabled: !!session, retry: false })
}

/** Lettre du compte : `subscribe: true` est l'accord donné par l'interrupteur. */
export function useUpdateLetter() {
  const session = useSession()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { tastes?: Tastes; subscribe?: boolean }) => {
      if (body.subscribe != null) track('letter', { subscribe: body.subscribe, origin: 'app' })
      return api<LetterResponse>('/api/v2/letter', { method: 'PUT', body })
    },
    onSuccess: (data) => qc.setQueryData(['letter', session?.user.id], data),
    onSettled: () => qc.invalidateQueries({ queryKey: ['letter'] }),
  })
}

/** Goûts : dans le compte si on est connecté, sinon (ou si le serveur ne répond pas) sur le téléphone. */
export function useSaveTastes() {
  const session = useSession()
  const qc = useQueryClient()
  const letter = useUpdateLetter()
  return async (tastes: Tastes) => {
    track('tastes_saved', { categories: tastes.categories.length, genres: tastes.genres.length, zones: tastes.zones.length, family: tastes.family, budget: tastes.budget })
    saveLocalTastes(tastes)
    if (session) {
      try {
        await letter.mutateAsync({ tastes })
        saveLocalTastes(null)
      } catch {
        // Gardés sur le téléphone : « Pour toi » les utilise, la prochaine connexion les reprend.
      }
    }
    void qc.invalidateQueries({ queryKey: ['for-you'] })
  }
}

export const useInvites = () => {
  const session = useSession()
  return useQuery({ queryKey: ['invites', session?.user.id], queryFn: () => api<InvitesResponse>('/api/v2/invites'), enabled: !!session, staleTime: 60_000, retry: false })
}

export function useCreateInvite() {
  const qc = useQueryClient()
  return useMutation({
    /** Une à trois sorties. `at` : la séance choisie, quand la sortie se joue plusieurs jours. */
    mutationFn: (events: { id: string; at?: string }[]): Promise<{ message: string }> =>
      events.length === 1 && !events[0].at
        ? api<InviteResponse>('/api/v2/invites', { method: 'POST', body: { eventId: events[0].id, device: deviceKey() } })
        : api<PollResponse>('/api/v2/polls', {
            method: 'POST',
            body: { eventIds: events.map((e) => e.id), dates: Object.fromEntries(events.flatMap((e) => (e.at ? [[e.id, e.at]] : []))), device: deviceKey() },
          }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['invites'] }),
    onError: (err) => showToast(errorMessage(err)),
  })
}

// ── Garder (avec ou sans compte) ────────────────────────────────────────

/** Ids gardés : ceux du compte si connecté, sinon ceux du téléphone. */
export function useSavedIds(): Set<string> {
  const session = useSession()
  const me = useMe()
  const local = useLocalState((s) => s.saves)
  if (session && me.data) return new Set([...me.data.saved.upcoming, ...me.data.saved.past].map((e) => e.id))
  return new Set(Object.keys(local))
}

export function useToggleSave() {
  const session = useSession()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ event, saved }: { event: CardEvent; saved: boolean }) => {
      Haptics.selectionAsync().catch(() => {})
      track('save', { saved })
      if (!session) {
        toggleLocalSave(event)
        return { saved }
      }
      return api<{ saved: boolean } & GamificationResult>('/api/saves', { method: 'POST', body: { eventId: event.id, saved } })
    },
    onMutate: async ({ event, saved }) => {
      if (!session) return
      const key = ['me', session.user.id]
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<MeResponse>(key)
      if (prev) {
        const upcoming = saved ? [...prev.saved.upcoming.filter((e) => e.id !== event.id), event] : prev.saved.upcoming.filter((e) => e.id !== event.id)
        const past = saved ? prev.saved.past : prev.saved.past.filter((e) => e.id !== event.id)
        qc.setQueryData<MeResponse>(key, { ...prev, saved: { upcoming, past } })
      }
      return { prev, key }
    },
    onSuccess: (_data, { event, saved }) => {
      if (saved) compterGeste('sortie_gardee', event.id)
      if (saved && firstTime('keepExplained')) showToast('Gardée : retrouve-la dans « Mes sorties », même sans réseau.', 5000)
    },
    onError: (err, { saved }, ctx) => {
      if (ctx?.prev) qc.setQueryData(ctx.key, ctx.prev)
      showToast(err instanceof ApiError && err.status === 0 ? 'Pas de connexion : réessaie quand tu as du réseau.' : saved ? 'La sortie n’a pas pu être gardée.' : 'La sortie n’a pas pu être retirée.')
    },
    onSettled: () => {
      if (session) qc.invalidateQueries({ queryKey: ['me'] })
    },
  })
}

// ── J'y vais, suivis, avis ──────────────────────────────────────────────

export function useToggleAttend(eventId: string) {
  const qc = useQueryClient()
  const alerts = useMe().data?.alerts
  return useMutation({
    mutationFn: (attending: boolean) => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
      track('attend', { attending })
      return api<{ attending: boolean } & GamificationResult>('/api/attendance', { method: 'POST', body: { eventId, attending } })
    },
    onSuccess: async (_data, attending) => {
      if (!attending || !firstTime('attendExplained')) return
      // On ne promet le rappel que s'il peut vraiment partir.
      const reachable = !!alerts?.notifyReminder && (alerts.emailEnabled || (alerts.pushEnabled && (await pushRegistered())))
      showToast(
        reachable
          ? 'C’est noté dans « Mes sorties » : on te le rappelle la veille.'
          : 'C’est noté dans « Mes sorties ». Pour un rappel la veille, active tes alertes dans les réglages.',
        6000
      )
    },
    onError: (err) => showToast(errorMessage(err)),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['attendance', eventId] })
      qc.invalidateQueries({ queryKey: ['me'] })
    },
  })
}

export function useFollowArtist() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ term, label, follow, id }: { term: string; label: string; follow: boolean; id?: string | null }) => {
      Haptics.selectionAsync().catch(() => {})
      track('follow', { kind: 'artist', follow })
      return follow
        ? api('/api/follows', { method: 'POST', body: { kind: 'artist', term, label } })
        : api('/api/follows', { method: 'DELETE', body: id ? { id } : { kind: 'artist', term } })
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['follow'] })
      qc.invalidateQueries({ queryKey: ['me'] })
    },
  })
}

export function useFollowVenue() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ venueId, follow }: { venueId: string; follow: boolean }) => {
      Haptics.selectionAsync().catch(() => {})
      track('follow', { kind: 'venue', follow })
      return api('/api/follows', { method: follow ? 'POST' : 'DELETE', body: { kind: 'venue', venueId } })
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['follow'] })
      qc.invalidateQueries({ queryKey: ['me'] })
    },
  })
}

export function useUnfollow() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api('/api/follows', { method: 'DELETE', body: { id } }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['follow'] })
      qc.invalidateQueries({ queryKey: ['me'] })
    },
  })
}

export function useUpdateAlerts() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (changes: Partial<MeResponse['alerts']>) => api<{ alerts: MeResponse['alerts'] }>('/api/v1/me', { method: 'PATCH', body: changes }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['me'] }),
  })
}

/** Compte une vue de fiche (comme le site), une fois par ouverture. */
export function countView(eventId: string) {
  api('/api/views', { method: 'POST', body: { eventId } }).catch(() => {})
}
