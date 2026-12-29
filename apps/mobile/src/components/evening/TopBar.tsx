import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import { ChevronLeft } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { IconButton, T } from '@/components/ui'
import { colors, GUTTER, HIT } from '@/theme'

/** Le haut des deux écrans : retour, puis le nom. */
export function TopBar() {
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.bar, { paddingTop: insets.top + 6 }]}>
      <IconButton label="Retour" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
        <ChevronLeft size={22} color={colors.text} />
      </IconButton>
      <T v="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
        Trois idées pour ce soir
      </T>
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: GUTTER, paddingBottom: 6, minHeight: HIT },
})
