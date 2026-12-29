import { memo, useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Callout, Marker } from 'react-native-maps'
import { colors, fonts } from '@/theme'

/**
 * Les marqueurs personnalisés ne sont redessinés que pendant leur première
 * seconde (tracksViewChanges), sinon la carte rame avec quelques centaines de points.
 */
function useTracks(dep: unknown) {
  const [tracks, setTracks] = useState(true)
  const [seen, setSeen] = useState(dep)
  // Le contenu change : on redessine pendant 600 ms (état ajusté pendant le rendu).
  if (dep !== seen) {
    setSeen(dep)
    setTracks(true)
  }
  useEffect(() => {
    if (!tracks) return
    const t = setTimeout(() => setTracks(false), 600)
    return () => clearTimeout(t)
  }, [tracks, dep])
  return tracks
}

/**
 * Plans ne lit que le « titre » d'un point, jamais son étiquette : sans lui, VoiceOver dit « Repère sur la carte »
 * (APP-003). La bulle que ce titre ouvrirait au toucher est remplacée par une bulle vide.
 */
function NoBubble() {
  return (
    <Callout tooltip>
      <View />
    </Callout>
  )
}

export const ClusterMarker = memo(function ClusterMarker({
  lat,
  lng,
  count,
  moment,
  onPress,
}: {
  lat: number
  lng: number
  count: number
  /** « ce soir », « ce week-end ». */
  moment: string
  onPress: () => void
}) {
  const tracks = useTracks(count)
  const label = `${count} lieux ${moment}, toucher pour zoomer`
  const size = count >= 100 ? 52 : count >= 25 ? 44 : 38
  return (
    <Marker
      coordinate={{ latitude: lat, longitude: lng }}
      onPress={onPress}
      tracksViewChanges={tracks}
      title={label}
      accessibilityLabel={label}>
      <View style={[styles.cluster, { width: size, height: size, borderRadius: size / 2 }]}>
        <Text style={styles.clusterText}>{count >= 1000 ? `${Math.round(count / 100) / 10} k` : count}</Text>
      </View>
      <NoBubble />
    </Marker>
  )
})

export const VenueMarker = memo(function VenueMarker({
  lat,
  lng,
  name,
  count,
  moment,
  selected,
  free,
  onPress,
}: {
  lat: number
  lng: number
  name: string
  count: number
  moment: string
  selected: boolean
  free: boolean
  onPress: () => void
}) {
  const tracks = useTracks(`${count}-${selected}`)
  const label = `${name}, ${count} sortie${count > 1 ? 's' : ''} ${moment}`
  return (
    <Marker
      coordinate={{ latitude: lat, longitude: lng }}
      onPress={onPress}
      tracksViewChanges={tracks}
      zIndex={selected ? 10 : 1}
      title={label}
      accessibilityLabel={label}>
      <View style={[styles.pin, selected && styles.pinSelected, free && !selected && styles.pinFree]}>
        <Text style={[styles.pinText, selected && { color: colors.bg }]}>{count}</Text>
      </View>
      <NoBubble />
    </Marker>
  )
})

const styles = StyleSheet.create({
  cluster: {
    backgroundColor: colors.accentStrong,
    borderWidth: 3,
    borderColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clusterText: { fontFamily: fonts.bold, fontSize: 14, color: colors.white },
  pin: {
    minWidth: 32,
    height: 32,
    paddingHorizontal: 9,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinFree: { borderColor: colors.free },
  pinSelected: { backgroundColor: colors.text, borderColor: colors.text },
  pinText: { fontFamily: fonts.bold, fontSize: 13, color: colors.text },
})
