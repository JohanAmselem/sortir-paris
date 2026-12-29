import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import MapView, { PROVIDER_DEFAULT, PROVIDER_GOOGLE, type Region } from 'react-native-maps'
import Constants from 'expo-constants'
import Supercluster, { type ClusterProperties, type PointFeature } from 'supercluster'
import { List, LocateFixed } from 'lucide-react-native'
import { router } from 'expo-router'
import { boxAbove, buildEventParams, countLine, rowsIn } from '@/shared'
import { Button, Chip, ErrorState, RowSkeleton, T } from '@/components/ui'
import { ClusterMarker, VenueMarker } from '@/components/map/MapMarkers'
import { OutingList } from '@/components/map/OutingList'
import { OutingRows } from '@/components/map/OutingRows'
import { VenuePanel, type SelectedVenue } from '@/components/map/VenuePanel'
import { useMapData, useMapRows } from '@/lib/queries'
import { errorMessage } from '@/lib/api'
import { track } from '@/lib/analytics'
import { locate, locateMessage } from '@/lib/location'
import type { MapFeature } from '@/lib/types'
import { colors, fonts, GUTTER, radius } from '@/theme'

type When = 'now' | 'tonight' | 'tomorrow' | 'weekend' | 'week' | 'month'
type VenueProps = MapFeature['properties']

/** La période, à la fin d'une phrase lue par le téléphone : « Le Point Virgule, 3 sorties ce soir ». */
const MOMENT: Record<When, string> = { now: 'en ce moment', tonight: 'ce soir', tomorrow: 'demain', weekend: 'ce week-end', week: 'cette semaine', month: 'ce mois-ci' }

const WHEN: Array<{ key: When; label: string }> = [
  { key: 'now', label: 'Maintenant' },
  { key: 'tonight', label: 'Ce soir' },
  { key: 'tomorrow', label: 'Demain' },
  { key: 'weekend', label: 'Ce week-end' },
  { key: 'week', label: 'Cette semaine' },
  { key: 'month', label: 'Ce mois-ci' },
]

/** La part de l'écran que la liste couvre : la carte reste visible et se déplace au-dessus. */
const LIST_SHARE = 0.65

/** Hauteur de la barre d'onglets flottante d'iOS (au-dessus de l'indicateur d'accueil). */
const IOS_TAB_BAR = 58

/** Fond de carte sombre pour Google Maps (Android) ; Plans suit l'apparence sombre. */
const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#17151f' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#a9a5b4' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0c0b11' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2a2735' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0e1a2b' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry', stylers: [{ color: '#1a1823' }] },
]

const PARIS: Region = { latitude: 48.8566, longitude: 2.3522, latitudeDelta: 0.12, longitudeDelta: 0.12 }

/**
 * Android n'affiche une carte qu'avec une clé Google Maps (app.config.ts : GOOGLE_MAPS_ANDROID_KEY).
 * Expo retire `android.config` de la config publique : on lit le drapeau `extra.androidMaps`.
 */
const ANDROID_KEY = (Constants.expoConfig?.extra as { androidMaps?: boolean } | undefined)?.androidMaps === true
const PROVIDER = Platform.OS === 'android' && ANDROID_KEY ? PROVIDER_GOOGLE : PROVIDER_DEFAULT

function zoomOf(r: Region): number {
  return Math.max(0, Math.min(20, Math.round(Math.log2(360 / Math.max(r.longitudeDelta, 1e-6)))))
}

function bboxOf(r: Region): [number, number, number, number] {
  return [r.longitude - r.longitudeDelta / 2, r.latitude - r.latitudeDelta / 2, r.longitude + r.longitudeDelta / 2, r.latitude + r.latitudeDelta / 2]
}

/** Le moment et « Gratuit », sur la carte comme sur la liste seule. */
function Filters({ when, free, onWhen, onFree }: { when: When; free: boolean; onWhen: (w: When) => void; onFree: () => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.chips}>
      {WHEN.map((w) => (
        <Chip
          key={w.key}
          floating
          small
          label={w.label}
          active={when === w.key}
          onPress={() => {
            onWhen(w.key)
            track('filter', { type: 'map_when' })
          }}
        />
      ))}
      <Chip
        floating
        small
        label="Gratuit"
        active={free}
        onPress={() => {
          onFree()
          track('filter', { type: 'map_free' })
        }}
      />
    </ScrollView>
  )
}

function MapScreen() {
  const insets = useSafeAreaInsets()
  const { height: screenHeight } = useWindowDimensions()
  const mapRef = useRef<MapView>(null)
  const [when, setWhen] = useState<When>('tonight')
  const [free, setFree] = useState(false)
  const [region, setRegion] = useState<Region>(PARIS)
  const [selected, setSelected] = useState<SelectedVenue | null>(null)
  const [userShown, setUserShown] = useState(false)
  const [locating, setLocating] = useState(false)
  const [locationMsg, setLocationMsg] = useState<string | null>(null)
  const [listOpen, setListOpen] = useState(false)
  const bottomOffset = Platform.OS === 'ios' ? insets.bottom + IOS_TAB_BAR : 16

  const params = useMemo(() => buildEventParams({ when, free }).toString(), [when, free])
  const map = useMapData(params)

  // La liste : les mêmes sorties que les points, pour la partie de carte visible au-dessus d'elle.
  const list = useMapRows(params, listOpen)
  const listNow = useMemo(() => new Date(list.dataUpdatedAt), [list.dataUpdatedAt])
  const rows = useMemo(() => {
    if (!listOpen || !list.data) return null
    const [west, south, east, north] = bboxOf(region)
    return rowsIn(list.data.rows, boxAbove({ west, south, east, north }, LIST_SHARE))
  }, [listOpen, list.data, region])

  /** La liste couvre le bas : la carte glisse, pour garder au-dessus ce qu'on regardait, et revient à la fermeture. */
  const slideMap = (way: 1 | -1) => {
    const next = { ...region, latitude: region.latitude - (way * region.latitudeDelta * LIST_SHARE) / 2 }
    setRegion(next)
    mapRef.current?.animateToRegion(next, 300)
  }
  const openList = () => {
    track('map_list')
    setSelected(null)
    setListOpen(true)
    slideMap(1)
  }
  const closeList = () => {
    setListOpen(false)
    slideMap(-1)
  }

  useEffect(() => {
    track('map_open')
  }, [])

  const index = useMemo(() => {
    const sc = new Supercluster<VenueProps>({ radius: 64, maxZoom: 16, minPoints: 2 })
    sc.load((map.data?.features ?? []) as PointFeature<VenueProps>[])
    return sc
  }, [map.data])

  const clusters = useMemo(() => index.getClusters(bboxOf(region), zoomOf(region)), [index, region])

  const zoomInto = useCallback(
    (clusterId: number, lat: number, lng: number) => {
      const z = Math.min(index.getClusterExpansionZoom(clusterId), 18)
      const delta = 360 / Math.pow(2, z)
      mapRef.current?.animateToRegion({ latitude: lat, longitude: lng, latitudeDelta: delta, longitudeDelta: delta }, 350)
    },
    [index]
  )

  // Même localisation que le reste de l'appli : message juste (refus, GPS lent, hors de Paris).
  const centerOnMe = async () => {
    setLocating(true)
    const r = await locate()
    setLocating(false)
    if (!r.ok) return setLocationMsg(locateMessage(r.reason))
    setLocationMsg(null)
    setUserShown(true)
    track('map_locate')
    mapRef.current?.animateToRegion({ latitude: r.coords.lat, longitude: r.coords.lng, latitudeDelta: 0.025, longitudeDelta: 0.025 }, 500)
  }

  const markers = clusters.map((f) => {
    const [lng, lat] = f.geometry.coordinates
    const p = f.properties as Partial<ClusterProperties> & Partial<VenueProps>
    if (p.cluster && p.cluster_id != null) {
      const id = p.cluster_id
      return <ClusterMarker key={`c-${id}`} lat={lat} lng={lng} count={p.point_count ?? 0} moment={MOMENT[when]} onPress={() => zoomInto(id, lat, lng)} />
    }
    const v = f.properties as VenueProps
    return (
      <VenueMarker
        key={`v-${v.slug}`}
        lat={lat}
        lng={lng}
        name={v.name}
        count={v.n}
        moment={MOMENT[when]}
        free={v.free > 0 && v.free === v.n}
        selected={selected?.slug === v.slug}
        onPress={() => {
          track('map_select')
          setListOpen(false)
          setSelected({ slug: v.slug, name: v.name, arr: v.arr, n: v.n })
        }}
      />
    )
  })

  return (
    <View style={styles.screen}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={PROVIDER}
        userInterfaceStyle="dark"
        customMapStyle={PROVIDER === PROVIDER_GOOGLE ? DARK_MAP_STYLE : undefined}
        initialRegion={PARIS}
        onRegionChangeComplete={setRegion}
        showsUserLocation={userShown}
        showsPointsOfInterests={false}
        showsCompass={false}
        toolbarEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        onPress={(e) => {
          // Toucher le fond de carte ferme le panneau (pas un marqueur).
          if (e.nativeEvent.action === 'marker-press') return
          setSelected(null)
          if (listOpen) closeList()
        }}
        accessibilityLabel="Carte des sorties à Paris">
        {markers}
      </MapView>

      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <Filters
          when={when}
          free={free}
          onWhen={(w) => {
            setWhen(w)
            setSelected(null)
          }}
          onFree={() => {
            setFree((f) => !f)
            setSelected(null)
          }}
        />

        {map.isFetching && !map.data ? (
          <View style={styles.status}>
            <ActivityIndicator color={colors.accent} size="small" />
            <Text style={styles.statusText}>Chargement de la carte…</Text>
          </View>
        ) : null}
        {map.isError ? (
          <Pressable accessibilityRole="button" onPress={() => map.refetch()} style={[styles.status, styles.statusError]}>
            <Text style={[styles.statusText, { color: colors.error }]}>{errorMessage(map.error)} Toucher pour réessayer.</Text>
          </Pressable>
        ) : null}
        {map.isSuccess && !map.data.features.length ? (
          <View style={styles.status}>
            <Text style={styles.statusText}>Aucune sortie repérée pour ce créneau. Essaie un autre moment.</Text>
          </View>
        ) : null}
        {Platform.OS === 'android' && !ANDROID_KEY ? (
          <View style={[styles.status, styles.statusError]}>
            <Text style={[styles.statusText, { color: colors.error }]}>La carte n’est pas encore disponible dans cette version Android.</Text>
          </View>
        ) : null}
        {locationMsg ? (
          <Pressable accessibilityRole="button" onPress={() => setLocationMsg(null)} style={styles.status}>
            <Text style={styles.statusText}>{locationMsg}</Text>
          </Pressable>
        ) : null}
      </View>

      {listOpen ? null : (
        <View style={[styles.actions, { bottom: (selected ? 440 : 16) + bottomOffset }]} pointerEvents="box-none">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Voir la liste"
            accessibilityHint="Les sorties de la carte, par heure"
            onPress={openList}
            style={({ pressed }) => [styles.action, { opacity: pressed ? 0.8 : 1 }]}>
            <List size={20} color={colors.text} />
            <Text style={styles.actionText}>Voir la liste</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Autour de moi"
            accessibilityHint="Centre la carte sur ta position"
            onPress={() => void centerOnMe()}
            disabled={locating}
            style={({ pressed }) => [styles.action, { opacity: pressed ? 0.8 : 1 }]}>
            {locating ? <ActivityIndicator color={colors.text} /> : <LocateFixed size={20} color={colors.text} />}
            <Text style={styles.actionText}>Autour de moi</Text>
          </Pressable>
        </View>
      )}

      {listOpen ? (
        <OutingList
          rows={rows}
          more={!!list.data?.more}
          error={list.error}
          onRetry={() => void list.refetch()}
          when={when}
          moment={MOMENT[when]}
          now={listNow}
          height={Math.round(screenHeight * LIST_SHARE)}
          bottomInset={bottomOffset}
          onClose={closeList}
        />
      ) : null}
      {selected ? <VenuePanel venue={selected} params={params} bottomInset={bottomOffset} onClose={() => setSelected(null)} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { position: 'absolute', left: 0, right: 0, top: 0 },
  listHead: { paddingHorizontal: GUTTER, paddingTop: 16, paddingBottom: 8 },
  chips: { paddingHorizontal: GUTTER, gap: 8, paddingBottom: 8 },
  status: {
    marginHorizontal: GUTTER,
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.glass,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  statusError: { backgroundColor: colors.hotSoft, borderColor: colors.hotSoft },
  statusText: { flex: 1, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.text },
  /** Côte à côte, 8 points d'écart ; sur un écran très étroit ou un très grand texte, l'un sous l'autre. */
  actions: { position: 'absolute', left: GUTTER, right: GUTTER, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: radius.full,
    // Fond plein : une ombre sur un fond transparent se calcule mal sur iOS.
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line2,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  actionText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
})

/**
 * Android sans clé Google Maps : react-native-maps ne peut pas créer la carte
 * (plantage natif). On ne la monte jamais : la liste s'affiche seule (APP-003).
 */
function ListScreen() {
  const insets = useSafeAreaInsets()
  const [when, setWhen] = useState<When>('tonight')
  const [free, setFree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const params = useMemo(() => buildEventParams({ when, free }).toString(), [when, free])
  const list = useMapRows(params)
  const now = useMemo(() => new Date(list.dataUpdatedAt), [list.dataUpdatedAt])
  const nearMe = async () => {
    setBusy(true)
    setMessage(null)
    const r = await locate()
    setBusy(false)
    if (!r.ok) return setMessage(locateMessage(r.reason))
    router.navigate({ pathname: '/agenda', params: { p: `when=tonight&lat=${r.coords.lat.toFixed(4)}&lng=${r.coords.lng.toFixed(4)}` } })
  }
  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <Filters when={when} free={free} onWhen={setWhen} onFree={() => setFree((f) => !f)} />
      <View style={styles.listHead}>
        <T v="title2" accessibilityRole="header">
          {list.data ? countLine(list.data.rows.length, 'outings', list.data.more, MOMENT[when]) : `Les sorties, ${MOMENT[when]}`}
        </T>
        <T v="small" style={{ marginTop: 2 }}>
          À Paris et autour, par heure
        </T>
        <Button label="Ce qui commence près de moi" kind="secondary" compact loading={busy} onPress={nearMe} style={{ marginTop: 12, alignSelf: 'flex-start' }} />
        {message ? <T v="small" style={{ color: colors.error, marginTop: 8 }}>{message}</T> : null}
      </View>
      {list.data ? (
        <OutingRows
          rows={list.data.rows}
          when={when}
          now={now}
          bottomInset={16}
          empty={
            <T v="small" style={{ paddingVertical: 16 }}>
              Aucune sortie repérée pour ce créneau. Essaie un autre moment.
            </T>
          }
        />
      ) : list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
      ) : (
        <RowSkeleton count={6} />
      )}
    </View>
  )
}

export default function CarteScreen() {
  return Platform.OS === 'android' && !ANDROID_KEY ? <ListScreen /> : <MapScreen />
}
