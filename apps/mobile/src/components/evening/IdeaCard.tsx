import { Pressable, StyleSheet, Text, View } from 'react-native'
import { RefreshCw } from 'lucide-react-native'
import { cardPrice, formatHour, premier, priceForPeople, tightLabel, timeline, typo, type EveningChoice } from '@/shared'
import { EventImage } from '@/components/EventImage'
import { openEvent, venueArea } from '@/components/EventCard'
import { SaveButton } from '@/components/SaveButton'
import { T } from '@/components/ui'
import { colors, fonts, radius } from '@/theme'

/** Une des trois sorties : l'essentiel, puis le calcul montré (TRO-001). ≈ : une estimation. */
export function IdeaCard({ choice, reason, people, now, onChange }: { choice: EveningChoice; reason: string | null; people: number; now: Date; onChange: (() => void) | null }) {
  const e = choice.event
  const t = timeline(choice)
  const area = venueArea(e.venue)
  const place = [e.venue?.name, area && premier(area)].filter(Boolean).join(' · ')
  const price = cardPrice(e)
  const cost = priceForPeople(e, people, true) ?? price.label
  const late = tightLabel(choice, now)
  const times: [string, string][] = [
    ['Pars avant', formatHour(t.leave)],
    ['Début', formatHour(t.start)],
    ['Fin', t.end ? `${t.endKnown ? '' : '≈ '}${formatHour(t.end)}` : 'Tard'],
    ...(t.back ? [['De retour', `≈ ${formatHour(t.back)}`] as [string, string]] : []),
  ]
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel={[e.title, place, cost, reason].filter(Boolean).join(', ')} onPress={() => openEvent(e, 'trois-idees')} style={({ pressed }) => [styles.open, { opacity: pressed ? 0.8 : 1 }]}>
          <EventImage uri={e.imageUrl} categorySlug={e.category?.slug} title={e.title} compact style={styles.image} />
          <View style={{ flex: 1 }}>
            <T v="bodyStrong" style={styles.title} numberOfLines={2}>
              {typo(e.title)}
            </T>
            <T v="small" numberOfLines={1}>
              {place}
            </T>
            <View style={styles.facts}>
              <Text maxFontSizeMultiplier={1.4} style={[styles.price, price.tone === 'free' && { color: colors.free }, price.tone === 'unknown' && { color: colors.muted }]}>
                {cost}
              </Text>
              {reason ? (
                <View style={styles.reason}>
                  <Text maxFontSizeMultiplier={1.4} style={styles.reasonText}>
                    {reason}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </Pressable>
        <SaveButton event={e} size={22} style={styles.save} />
      </View>
      <View style={styles.times}>
        {times.map(([what, hour]) => (
          <View key={what} style={styles.time} accessible accessibilityLabel={`${what} ${hour.replace('≈', 'environ')}`}>
            <Text maxFontSizeMultiplier={1.3} style={styles.timeWhat} numberOfLines={1}>
              {what}
            </Text>
            <Text maxFontSizeMultiplier={1.3} style={styles.timeHour} numberOfLines={1}>
              {hour}
            </Text>
          </View>
        ))}
      </View>
      {late ? (
        <Text style={styles.late} accessibilityLiveRegion="polite">
          {late}
        </Text>
      ) : null}
      {onChange ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Changer celle-ci : ${e.title}`} onPress={onChange} style={({ pressed }) => [styles.change, { opacity: pressed ? 0.7 : 1 }]}>
          <RefreshCw size={16} color={colors.accent} />
          <Text maxFontSizeMultiplier={1.5} style={styles.changeText}>Changer celle-ci</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 2 },
  head: { flexDirection: 'row', alignItems: 'flex-start' },
  open: { flex: 1, flexDirection: 'row', gap: 12 },
  image: { width: 76, height: 76, borderRadius: 16, overflow: 'hidden' },
  title: { fontFamily: fonts.bold, lineHeight: 20 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4, marginTop: 6 },
  price: { fontFamily: fonts.bold, fontSize: 14, lineHeight: 20, color: colors.text },
  reason: { borderRadius: radius.full, backgroundColor: colors.accentSoft, paddingHorizontal: 10, paddingVertical: 2 },
  reasonText: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.accent },
  save: { backgroundColor: 'transparent', marginTop: -6, marginRight: -6 },
  times: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line2, marginTop: 10, paddingTop: 8, gap: 4 },
  time: { flex: 1 },
  timeWhat: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 16, color: colors.muted },
  timeHour: { fontFamily: fonts.bold, fontSize: 14, lineHeight: 19, color: colors.text },
  late: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: colors.hotText, marginTop: 8 },
  change: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44 },
  changeText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.accent },
})
