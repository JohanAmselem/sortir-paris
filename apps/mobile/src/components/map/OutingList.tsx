/** Le panneau « Voir la liste » de la carte (APP-003) : les sorties de la partie de carte encore visible. */
import { useEffect, useState } from 'react'
import { ActivityIndicator, Animated, BackHandler, Pressable, StyleSheet, View } from 'react-native'
import { X } from 'lucide-react-native'
import { countLine, type MapRow } from '@/shared'
import { ErrorState, T } from '@/components/ui'
import { errorMessage } from '@/lib/api'
import { colors, GUTTER, HIT } from '@/theme'
import { OutingRows } from './OutingRows'

export function OutingList({
  rows,
  more,
  error,
  onRetry,
  when,
  moment,
  now,
  height,
  bottomInset,
  onClose,
}: {
  /** Les lignes de la zone ; `null` pendant le chargement. */
  rows: MapRow[] | null
  more: boolean
  error: unknown
  onRetry: () => void
  when: string
  /** « ce soir », « demain »… */
  moment: string
  now: Date
  height: number
  bottomInset: number
  onClose: () => void
}) {
  const [slide] = useState(() => new Animated.Value(0))
  useEffect(() => {
    Animated.spring(slide, { toValue: 1, useNativeDriver: true, damping: 20, stiffness: 180 }).start()
  }, [slide])
  // Android : le bouton retour ferme la liste, pas l'onglet.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose()
      return true
    })
    return () => sub.remove()
  }, [onClose])

  return (
    <Animated.View
      onAccessibilityEscape={onClose}
      style={[styles.panel, { height, transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }] }]}>
      <View style={styles.handle} />
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <T v="title3" accessibilityRole="header" accessibilityLiveRegion="polite">
            {rows ? countLine(rows.length, 'outings', more, moment) : error ? 'La liste' : 'On cherche les sorties…'}
          </T>
          <T v="small">Dans la partie de la carte affichée</T>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Fermer la liste" onPress={onClose} style={styles.close}>
          <X size={20} color={colors.text} />
        </Pressable>
      </View>
      {rows ? (
        <OutingRows
          rows={rows}
          when={when}
          now={now}
          bottomInset={bottomInset}
          empty={
            <T v="small" style={{ paddingVertical: 16 }}>
              Aucune sortie ici. Dézoome la carte ou change de moment.
            </T>
          }
        />
      ) : error ? (
        <ErrorState message={errorMessage(error)} onRetry={onRetry} />
      ) : (
        <ActivityIndicator color={colors.accent} style={{ marginVertical: 24 }} />
      )}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    paddingTop: 8,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -6 },
    elevation: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.line2, marginBottom: 8 },
  head: { flexDirection: 'row', alignItems: 'center', paddingLeft: GUTTER, paddingRight: 8, paddingBottom: 6, gap: 8 },
  close: { width: HIT, height: HIT, alignItems: 'center', justifyContent: 'center' },
})
