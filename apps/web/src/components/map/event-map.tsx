'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { CalendarDays, ChevronDown, ChevronUp, Loader2, LocateFixed, TramFront, X } from 'lucide-react'
import { EventCard } from '@/components/events/event-card'
import { CATEGORIES } from '@/lib/events/taxonomy'
import { MAPBOX_STYLE_URL, inFrench, themeColor } from '@/lib/map-style'
import { monthTitle } from '@/lib/agenda-view'
import type { Station } from '@/lib/evening/stations'
import { countLine, listTitle, rowsIn, STATION_KM, zoneLine, type Box, type ListTab } from '@/lib/map-list'
import { nextMonthKeys } from '@/lib/paris-time'
import type { CardEvent, EventPage } from '@/lib/events/types'
import { track } from '@/lib/analytics'
import { cn } from '@/lib/utils'
import { OutingList, useMapRows } from './outing-list'
import { StationField } from './station-field'

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || ''
const PARIS: [number, number] = [2.3488, 48.8566]
/** Sans fond de carte après ce délai, on montre la liste : elle ne dépend pas de la carte. */
const STYLE_WAIT_MS = 12_000

/** Le même choix de date que l'Agenda : une fenêtre, un mois ou un jour. */
const WHEN = [
  { id: 'tonight', label: 'Ce soir' },
  { id: 'tomorrow', label: 'Demain' },
  { id: 'weekend', label: 'Week-end' },
  { id: 'week', label: '7 jours' },
  { id: 'month', label: '30 jours' },
] as const

const isPreset = (when: string) => WHEN.some((w) => w.id === when)

interface VenueProps {
  slug: string
  name: string
  arr: string | null
  n: number
  free: number
  cat: string
  top: string
}

interface MapState {
  when: string
  cat: string | null
  free: boolean
  /** Hide cinemas: hundreds of séances otherwise drown the map. */
  noCinema?: boolean
  /** Filtres venus de la liste (quartier, prix, mot…), sans bouton à eux dans la barre. */
  extra?: { params: string; label: string } | null
}

export interface EventMapProps {
  initialView: { lat: number; lng: number; zoom: number } | null
  initialState: MapState
}

function stateParams(s: MapState) {
  const p = new URLSearchParams(s.extra?.params)
  p.set('when', s.when)
  if (s.cat) p.set('cat', s.cat)
  if (s.free) p.set('free', '1')
  if (s.noCinema && s.cat !== 'cinema') p.set('xcat', 'cinema')
  return p
}

export function EventMap({ initialView, initialState }: EventMapProps) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<mapboxgl.Map | null>(null)
  const userMarker = useRef<mapboxgl.Marker | null>(null)
  const [ready, setReady] = useState(false)
  const [mapError, setMapError] = useState<string | null>(TOKEN ? null : 'La carte n’est pas configurée.')
  const [state, setState] = useState<MapState>(initialState)
  const [data, setData] = useState<GeoJSON.FeatureCollection<GeoJSON.Point, VenueProps> | null>(null)
  const [loading, setLoading] = useState(false)
  const [dataError, setDataError] = useState(false)
  const [inView, setVisible] = useState<VenueProps[] | null>(null)
  // Rien n'est compté tant que la carte n'a pas dessiné les lieux : « Chargement… », jamais « 0 sortie ».
  const visible = useMemo(() => inView ?? [], [inView])
  const counting = !inView && !dataError
  const [selected, setSelected] = useState<VenueProps | null>(null)
  const [selectedEvents, setSelectedEvents] = useState<CardEvent[] | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [geo, setGeo] = useState<{ status: 'idle' | 'loading' | 'error'; message?: string }>({ status: 'idle' })
  const nowIso = useMemo(() => new Date().toISOString(), [])
  const [attempt, setAttempt] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const [tab, setTab] = useState<ListTab>(initialState.cat === 'cinema' ? 'cinema' : 'outings')
  const [stationOpen, setStationOpen] = useState(false)
  const [station, setStation] = useState<Station | null>(null)
  // Fermée, sur téléphone, la liste ne télécharge rien.
  const [wide] = useState(() => window.matchMedia('(min-width: 768px)').matches)
  const list = useMapRows(useMemo(() => stateParams(state).toString(), [state]), tab, wide || panelOpen || mapError != null)

  /** Ce que la liste montre : la zone de la carte, ou les alentours de la station quand il n'y a pas de carte. */
  const rows = useMemo(
    () => (list.data ? rowsIn(list.data.rows, mapError ? (station ? { lat: station.lat, lng: station.lng, km: STATION_KM } : null) : box) : null),
    [list.data, mapError, station, box]
  )

  // ── Init map ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!TOKEN || !container.current || map.current) return
    mapboxgl.accessToken = TOKEN
    let m: mapboxgl.Map
    try {
      m = new mapboxgl.Map({
        container: container.current,
        style: MAPBOX_STYLE_URL,
        center: initialView ? [initialView.lng, initialView.lat] : PARIS,
        zoom: initialView?.zoom ?? 12,
        minZoom: 9,
        maxBounds: [
          [1.4, 48.1],
          [3.6, 49.3],
        ],
        attributionControl: false,
        cooperativeGestures: false,
      })
    } catch {
      setMapError('Ton navigateur ne peut pas afficher la carte.')
      return
    }
    map.current = m
    // Le fond de carte vient d'un prestataire : refus, panne ou lenteur, la liste prend le relais.
    let styled = false
    const fail = () => {
      if (map.current !== m) return
      map.current = null
      setReady(false)
      setMapError('La carte ne s’affiche pas.')
      setTimeout(() => m.remove(), 0)
    }
    const slow = setTimeout(() => !styled && fail(), STYLE_WAIT_MS)
    m.on('style.load', () => {
      styled = true
      clearTimeout(slow)
    })
    m.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-left')
    m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    m.on('error', (e) => {
      if (!styled || String(e.error?.message ?? '').match(/401|403|token/i)) fail()
    })

    m.on('load', () => {
      for (const layer of m.getStyle()?.layers ?? []) {
        const field = layer.type === 'symbol' ? layer.layout?.['text-field'] : null
        if (field && JSON.stringify(field).includes('"name_en"')) m.setLayoutProperty(layer.id, 'text-field', inFrench(field))
      }
      // Couleurs du thème « Nuit », lues dans la feuille de style (jetons de globals.css).
      const ink = themeColor('--color-ink')
      const paper = themeColor('--color-paper')
      const accent = themeColor('--color-accent')
      const free = themeColor('--color-free')
      m.addSource('venues', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        cluster: true,
        clusterRadius: 60,
        clusterMaxZoom: 15,
        clusterProperties: { total: ['+', ['get', 'n']] },
      })
      m.addLayer({
        id: 'clusters',
        type: 'circle',
        source: 'venues',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': ink,
          'circle-radius': ['step', ['get', 'total'], 16, 10, 20, 50, 26, 200, 32],
          'circle-stroke-width': 3,
          'circle-stroke-color': paper,
        },
      })
      m.addLayer({
        id: 'cluster-count',
        type: 'symbol',
        source: 'venues',
        filter: ['has', 'point_count'],
        layout: { 'text-field': ['get', 'total'], 'text-size': 13, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'] },
        paint: { 'text-color': paper },
      })
      m.addLayer({
        id: 'venue',
        type: 'circle',
        source: 'venues',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': ['case', ['>', ['get', 'free'], 0], free, accent],
          'circle-radius': ['interpolate', ['linear'], ['get', 'n'], 1, 8, 10, 13, 40, 18],
          'circle-stroke-width': 2.5,
          'circle-stroke-color': paper,
        },
      })
      m.addLayer({
        id: 'venue-count',
        type: 'symbol',
        source: 'venues',
        filter: ['all', ['!', ['has', 'point_count']], ['>', ['get', 'n'], 1]],
        layout: { 'text-field': ['get', 'n'], 'text-size': 11, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'] },
        paint: { 'text-color': paper },
      })
      m.addLayer({
        id: 'venue-label',
        type: 'symbol',
        source: 'venues',
        filter: ['!', ['has', 'point_count']],
        minzoom: 14,
        layout: {
          'text-field': ['get', 'name'],
          'text-size': 12,
          'text-offset': [0, 1.5],
          'text-anchor': 'top',
          'text-optional': true,
          'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
        },
        paint: { 'text-color': ink, 'text-halo-color': paper, 'text-halo-width': 1.5 },
      })

      m.on('click', 'clusters', (e) => {
        const f = e.features?.[0]
        if (!f) return
        const src = m.getSource('venues') as mapboxgl.GeoJSONSource
        src.getClusterExpansionZoom(f.properties!.cluster_id, (err, zoom) => {
          if (err || zoom == null) return
          m.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom: zoom + 0.5 })
        })
      })
      m.on('click', 'venue', (e) => {
        const f = e.features?.[0]
        if (!f) return
        setSelected(f.properties as unknown as VenueProps)
        track('map_select')
      })
      for (const id of ['clusters', 'venue']) {
        m.on('mouseenter', id, () => (m.getCanvas().style.cursor = 'pointer'))
        m.on('mouseleave', id, () => (m.getCanvas().style.cursor = ''))
      }
      setReady(true)
    })

    track('map_open')
    return () => {
      clearTimeout(slow)
      if (map.current !== m) return
      m.remove()
      map.current = null
    }
  }, [initialView, attempt])

  // ── Data ─────────────────────────────────────────────────────────────────
  const loadData = useCallback(async (s: MapState) => {
    setLoading(true)
    setDataError(false)
    try {
      const res = await fetch(`/api/map?${stateParams(s)}`)
      if (!res.ok) throw new Error(String(res.status))
      setData(await res.json())
    } catch {
      setDataError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData(state)
  }, [state, loadData])

  useEffect(() => {
    if (!ready || !data || !map.current) return
    ;(map.current.getSource('venues') as mapboxgl.GeoJSONSource).setData(data)
  }, [ready, data])

  // ── Venues in the viewport (list sync) + URL sync ────────────────────────
  const syncViewport = useCallback(() => {
    const m = map.current
    if (!m || !data) return
    const b = m.getBounds()
    if (!b) return
    const inView = data.features
      .filter((f) => b.contains(f.geometry.coordinates as [number, number]))
      .map((f) => f.properties)
      .sort((a, b2) => b2.n - a.n)
    setVisible(inView)
    setBox({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() })
    const c = m.getCenter()
    const p = stateParams(state)
    p.set('lat', c.lat.toFixed(4))
    p.set('lng', c.lng.toFixed(4))
    p.set('zoom', m.getZoom().toFixed(1))
    window.history.replaceState(null, '', `/carte?${p}`)
  }, [data, state])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    syncViewport()
    m.on('moveend', syncViewport)
    return () => {
      m.off('moveend', syncViewport)
    }
  }, [ready, syncViewport])

  // ── Selection: load the venue's events ──────────────────────────────────
  useEffect(() => {
    if (!selected) return
    setSelectedEvents(null)
    const p = stateParams(state)
    p.set('venue', selected.slug)
    p.set('sort', 'soon')
    p.set('limit', '12')
    const ac = new AbortController()
    fetch(`/api/events?${p}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((page: EventPage) => setSelectedEvents(page.events))
      .catch((e) => {
        if (e?.name !== 'AbortError') setSelectedEvents([])
      })
    return () => ac.abort()
  }, [selected, state])

  // Close selection with Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setSelected(null)
      setStationOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const locate = () => {
    if (!('geolocation' in navigator)) return setGeo({ status: 'error', message: 'Géolocalisation indisponible.' })
    setGeo({ status: 'loading' })
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lngLat: [number, number] = [pos.coords.longitude, pos.coords.latitude]
        setGeo({ status: 'idle' })
        setStation(null)
        if (!map.current) return
        if (pos.coords.latitude < 48.1 || pos.coords.latitude > 49.3 || pos.coords.longitude < 1.4 || pos.coords.longitude > 3.6) {
          setGeo({ status: 'error', message: 'Tu sembles loin de Paris : on reste centré sur la ville.' })
          return
        }
        userMarker.current?.remove()
        const el = document.createElement('div')
        el.className = 'h-4 w-4 rounded-full border-[3px] border-ink bg-accent-strong shadow-glow'
        el.setAttribute('aria-label', 'Ma position')
        userMarker.current = new mapboxgl.Marker({ element: el }).setLngLat(lngLat).addTo(map.current)
        map.current.flyTo({ center: lngLat, zoom: 14.5 })
        track('map_locate', { from: 'map' })
      },
      (err) => setGeo({ status: 'error', message: err.code === 1 ? 'Autorise la localisation pour voir ce qu’il y a autour de toi.' : 'Position introuvable pour le moment.' }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60_000 }
    )
  }

  /** La station reste sur l'appareil : seule la carte bouge, et la liste avec elle. */
  const goToStation = (s: Station) => {
    setStation(s)
    setStationOpen(false)
    setSelected(null)
    setGeo({ status: 'idle' })
    userMarker.current?.remove()
    if (!map.current) return
    const el = document.createElement('div')
    el.className = 'h-4 w-4 rounded-full border-[3px] border-ink bg-accent-strong shadow-glow'
    el.setAttribute('role', 'img')
    el.setAttribute('aria-label', `Station ${s.name}`)
    userMarker.current = new mapboxgl.Marker({ element: el }).setLngLat([s.lng, s.lat]).addTo(map.current)
    map.current.flyTo({ center: [s.lng, s.lat], zoom: 14.5 })
  }

  const totalVisible = visible.reduce((s, v) => s + v.n, 0)
  const now = new Date(nowIso)

  const title = listTitle(state.when, now)
  // Une catégorie choisie, ou « Sans cinéma » : une seule liste, pas d'onglets.
  const tabs = !state.cat && !state.noCinema ? { tab, onTab: setTab } : null

  if (mapError) {
    return (
      <div className="h-full overflow-y-auto bg-paper">
        <div className="mx-auto max-w-2xl px-4 pb-10 pt-6">
          <h2 className="t-title1 text-ink">{title}</h2>
          <p className="t-small mt-1 text-text-secondary" role="status">
            {mapError} La liste, elle, fonctionne.{' '}
            {TOKEN && (
              <button
                type="button"
                onClick={() => {
                  setMapError(null)
                  setAttempt((n) => n + 1)
                }}
                className="-my-3 inline-flex min-h-11 items-center font-semibold text-accent underline"
              >
                Réessayer
              </button>
            )}
          </p>
          {state.extra && (
            <button type="button" onClick={() => setState((s) => ({ ...s, extra: null }))} className="t-small mt-3 inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-ink bg-ink px-4 font-semibold text-paper">
              <span className="truncate">{state.extra.label}</span>
              <X className="h-4 w-4 shrink-0" aria-hidden />
              <span className="sr-only">(retirer)</span>
            </button>
          )}
          <StationField className="mt-4" value={station} onPick={setStation} onClear={() => setStation(null)} />
          <OutingList list={list} rows={rows} place={station ? `à moins de 1,5 km de ${station.name}` : 'à Paris et autour'} hint={station ? 'Essaie une autre station.' : 'Change de date dans l’agenda.'} when={state.when} filters={stateParams(state)} tabs={tabs} now={now} showCount className="mt-2" />
        </div>
      </div>
    )
  }

  const chip = 't-small h-11 shrink-0 whitespace-nowrap rounded-full border px-4 font-semibold shadow-md backdrop-blur-md transition-colors'
  const off = 'border-border-strong bg-paper/85 text-ink hover:border-ink'
  const on = 'border-ink bg-ink text-paper'
  const months = nextMonthKeys(13, now).slice(1)
  const pickedMonth = /^\d{4}-\d{2}$/.test(state.when) ? state.when : ''
  const pickedDay = /^\d{4}-\d{2}-\d{2}$/.test(state.when) ? state.when : ''

  return (
    <div className="relative h-full w-full">
      <div ref={container} className="absolute inset-0 h-full w-full" role="region" aria-label="Carte des sorties à Paris" />

      {/* Quand, et quoi : les mêmes choix que l'Agenda */}
      <div className="absolute inset-x-0 top-0 z-10 p-3">
        <div className="rail scrollbar-hide mx-0 px-0 pb-1" role="group" aria-label="Quand ?">
          {state.extra && (
            <button type="button" onClick={() => setState((s) => ({ ...s, extra: null }))} className={cn(chip, on, 'inline-flex max-w-[70vw] items-center gap-1.5')}>
              <span className="truncate">{state.extra.label}</span>
              <X className="h-4 w-4 shrink-0" aria-hidden />
              <span className="sr-only">(retirer)</span>
            </button>
          )}
          {WHEN.map((w) => (
            <button
              key={w.id}
              type="button"
              aria-pressed={state.when === w.id}
              onClick={() => setState((s) => ({ ...s, when: w.id }))}
              className={cn(chip, state.when === w.id ? on : off)}
            >
              {w.label}
            </button>
          ))}
          <label className="relative shrink-0">
            <span className="sr-only">Un mois</span>
            <select
              value={pickedMonth}
              onChange={(e) => e.target.value && setState((s) => ({ ...s, when: e.target.value }))}
              className={cn(chip, 'appearance-none pl-4 pr-9', pickedMonth ? on : off)}
            >
              <option value="">Un mois…</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthTitle(m, now)}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-3.5 h-4 w-4" aria-hidden />
          </label>
          <label className={cn(chip, 'relative flex items-center gap-2', pickedDay ? on : off)}>
            <CalendarDays className="h-4 w-4" aria-hidden />
            <span className="sr-only">Un jour précis</span>
            <input
              type="date"
              value={pickedDay}
              min={nowIso.slice(0, 10)}
              onChange={(e) => e.target.value && setState((s) => ({ ...s, when: e.target.value }))}
              className="t-small w-[8.5rem] bg-transparent font-semibold text-inherit [color-scheme:dark] focus:outline-none"
            />
          </label>
          <button
            type="button"
            aria-pressed={state.free}
            onClick={() => setState((s) => ({ ...s, free: !s.free }))}
            className={cn(chip, state.free ? 'border-free bg-free text-paper' : off)}
          >
            Gratuit
          </button>
          {state.cat !== 'cinema' && (
            <button type="button" aria-pressed={Boolean(state.noCinema)} onClick={() => setState((s) => ({ ...s, noCinema: !s.noCinema }))} className={cn(chip, state.noCinema ? on : off)}>
              Sans cinéma
            </button>
          )}
          <label className="relative shrink-0">
            <span className="sr-only">Catégorie</span>
            <select
              value={state.cat ?? ''}
              onChange={(e) => setState((s) => ({ ...s, cat: e.target.value || null }))}
              className={cn(chip, 'appearance-none pl-4 pr-9', state.cat ? on : off)}
            >
              <option value="">Tout type</option>
              {CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.plural}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-3.5 h-4 w-4" aria-hidden />
          </label>
        </div>
        {!isPreset(state.when) && (
          <p className="t-small mt-1 inline-flex rounded-full bg-paper/85 px-3 py-1 font-semibold text-ink backdrop-blur-md">
            {pickedDay ? new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${pickedDay}T12:00:00Z`)) : pickedMonth ? monthTitle(pickedMonth, now) : 'Période choisie dans l’agenda'}
          </p>
        )}
      </div>

      {/* Autour d'une station (rien n'est demandé), ou de moi (le navigateur demande) */}
      <div className="absolute inset-x-3 top-32 z-10 flex justify-between gap-2 md:left-auto md:top-28 md:justify-end">
        <div className="relative min-w-0">
          <button
            type="button"
            aria-expanded={stationOpen}
            aria-controls="choix-station"
            onClick={() => {
              setStationOpen((o) => !o)
              setGeo({ status: 'idle' })
            }}
            className="t-small flex h-11 max-w-full items-center gap-2 rounded-full border border-border-strong bg-paper/85 px-4 max-[359px]:px-3 font-semibold text-ink shadow-md backdrop-blur-md"
          >
            <TramFront className="h-4 w-4 shrink-0 text-accent" aria-hidden />
            <span className="truncate">
              {station ? (
                station.name
              ) : (
                <>
                  <span className="md:hidden">Une station</span>
                  <span className="hidden md:inline">Autour d’une station</span>
                </>
              )}
            </span>
          </button>
          {stationOpen && (
            <div id="choix-station" className="absolute left-0 top-13 w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl border border-border-strong bg-paper p-3 shadow-xl md:left-auto md:right-0">
              <StationField autoFocus value={null} onPick={goToStation} />
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={locate}
          className="t-small flex h-11 shrink-0 items-center gap-2 rounded-full border border-border-strong bg-paper/85 px-4 max-[359px]:px-3 font-semibold text-ink shadow-md backdrop-blur-md"
        >
          {geo.status === 'loading' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LocateFixed className="h-4 w-4 text-accent" aria-hidden />}
          Autour de moi
        </button>
      </div>

      {(loading || dataError || geo.status === 'error') && (
        <div className="t-small absolute left-1/2 top-44 z-10 -translate-x-1/2 rounded-full bg-ink px-4 py-2 font-semibold text-paper shadow-md md:top-40" role="status">
          {loading ? 'Chargement…' : dataError ? (
            <button type="button" onClick={() => loadData(state)} className="underline">
              Erreur de chargement, réessayer
            </button>
          ) : (
            geo.message
          )}
        </div>
      )}

      {/* Panel: selected venue, or venues in view */}
      <section
        aria-label={selected ? `Programme de ${selected.name}` : 'Sorties dans cette zone'}
        className={cn(
          'absolute inset-x-0 bottom-0 z-20 flex max-h-[70%] flex-col rounded-t-2xl border-t border-border-strong bg-paper shadow-xl transition-[max-height] md:inset-y-3 md:left-3 md:right-auto md:top-40 md:max-h-none md:w-[380px] md:rounded-2xl md:border',
          !panelOpen && !selected && 'max-h-24 md:max-h-none'
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          {selected ? (
            <div className="min-w-0">
              <p className="t-title3 truncate text-ink">{selected.name}</p>
              <p className="t-small text-text-secondary">
                {selected.n} sortie{selected.n > 1 ? 's' : ''}
                {selected.arr ? ` · ${selected.arr}` : ''} ·{' '}
                <Link href={`/lieux/${selected.slug}`} className="font-semibold text-accent underline">
                  Fiche du lieu
                </Link>
              </p>
            </div>
          ) : (
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setPanelOpen((o) => !o)} aria-expanded={panelOpen}>
              {/* Fermée (mobile) : combien. Ouverte, et sur ordinateur : la liste par heure. */}
              <span className={cn('block', panelOpen ? 'hidden' : 'md:hidden')}>
                <span className="t-title3 block text-balance text-ink">{counting ? 'Chargement…' : zoneLine(totalVisible, Boolean(tabs))}</span>
                <span className="t-small block text-text-secondary">{counting ? 'On cherche les sorties autour' : `${visible.length} ${visible.length > 1 ? 'lieux' : 'lieu'} · zoome pour affiner`}</span>
              </span>
              <span className={cn(panelOpen ? 'block' : 'hidden md:block')}>
                <span className="t-title3 block text-ink">{title}</span>
                <span className="t-small block text-text-secondary">{!rows ? 'On cherche les sorties autour' : countLine(rows.length, tab, list.data!.more, 'dans cette zone')}</span>
              </span>
            </button>
          )}
          {selected ? (
            <button type="button" onClick={() => setSelected(null)} aria-label="Fermer" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-surface-hover">
              <X className="h-5 w-5" aria-hidden />
            </button>
          ) : (
            <button type="button" onClick={() => setPanelOpen((o) => !o)} aria-label={panelOpen ? 'Réduire la liste' : 'Afficher la liste'} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-surface-hover md:hidden">
              {panelOpen ? <ChevronDown className="h-5 w-5" aria-hidden /> : <ChevronUp className="h-5 w-5" aria-hidden />}
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-4">
          {selected ? (
            selectedEvents == null ? (
              <div className="space-y-3 py-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="skeleton h-[76px] rounded-xl" />
                ))}
              </div>
            ) : selectedEvents.length === 0 ? (
              <p className="t-body py-4 text-text-secondary">Pas de sortie pour ces filtres ici.</p>
            ) : (
              <div className="divide-y divide-border">
                {selectedEvents.map((e) => (
                  <EventCard key={e.id} event={e} variant="row" now={now} />
                ))}
              </div>
            )
          ) : (
            <OutingList list={list} rows={rows} place="dans cette zone" hint="Dézoome ou change de filtre." when={state.when} filters={stateParams(state)} tabs={tabs} now={now} />
          )}
        </div>
      </section>
    </div>
  )
}
