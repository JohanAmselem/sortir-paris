/**
 * Les sorties de la carte, une par ligne : heure, titre, lieu et prix, dans l'ordre des heures (APP-003).
 * Mêmes lignes et même ordre que la liste du site (apps/web/src/lib/map-list.ts).
 */
import { memo, useMemo, type ReactElement } from 'react'
import { Pressable, SectionList, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import { groupRows, premier, rowTime, typo, type MapRow } from '@/shared'
import { T } from '@/components/ui'
import { track } from '@/lib/analytics'
import { colors, fonts, GUTTER } from '@/theme'

const Row = memo(function Row({ row, now }: { row: MapRow; now: Date }) {
  const time = rowTime(row, now)
  /** Grand texte choisi sur le téléphone : le titre passe sur deux lignes plutôt que d'être coupé. */
  const lines = useWindowDimensions().fontScale > 1.3 ? 2 : 1
  const place = [row.venue, row.area && premier(row.area)].filter(Boolean).join(' · ')
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[time, row.title, place, row.price].join(', ')}
      onPress={() => {
        track('event_open', { origin: 'carte-liste' })
        router.push({ pathname: '/evenements/[slug]', params: { slug: row.slug } })
      }}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}>
      <Text maxFontSizeMultiplier={1.3} style={[styles.time, !/^\d/.test(time) && styles.timeWords]}>
        {time}
      </Text>
      <View style={styles.what}>
        <T v="bodyStrong" numberOfLines={lines}>
          {typo(row.title)}
        </T>
        <T v="small" numberOfLines={lines}>
          {place}
        </T>
      </View>
      <Text maxFontSizeMultiplier={1.4} style={[styles.price, row.tone === 'free' && { color: colors.free }, row.tone === 'unknown' && styles.unknown]}>
        {row.price}
      </Text>
    </Pressable>
  )
})

export function OutingRows({ rows, when, now, bottomInset, empty }: { rows: MapRow[]; when: string; now: Date; bottomInset: number; empty: ReactElement }) {
  const sections = useMemo(() => groupRows(rows, now, when).map((g) => ({ key: g.key, title: g.label, data: g.rows })), [rows, now, when])
  return (
    <SectionList
      sections={sections}
      keyExtractor={(r) => r.slug + r.start}
      renderItem={({ item }) => <Row row={item} now={now} />}
      renderSectionHeader={({ section }) =>
        section.title ? (
          <T v="small" accessibilityRole="header" style={styles.section}>
            {section.title}
          </T>
        ) : null
      }
      ItemSeparatorComponent={Separator}
      ListEmptyComponent={empty}
      stickySectionHeadersEnabled={false}
      initialNumToRender={12}
      contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: bottomInset + 12 }}
    />
  )
}

const Separator = () => <View style={styles.sep} />

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 62, paddingVertical: 8, gap: 6 },
  time: { width: 62, fontFamily: fonts.bold, fontSize: 14, lineHeight: 18, color: colors.hotText },
  /** « En cours », « Heure à vérifier ». */
  timeWords: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 15 },
  what: { flex: 1, minWidth: 0 },
  price: { maxWidth: 112, paddingLeft: 6, textAlign: 'right', fontFamily: fonts.bold, fontSize: 14, lineHeight: 19, color: colors.text },
  unknown: { fontFamily: fonts.semibold, color: colors.muted },
  section: { fontFamily: fonts.semibold, paddingTop: 16, paddingBottom: 2 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
})
