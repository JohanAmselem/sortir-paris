import { useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Check, ChevronDown } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { T } from '@/components/ui'
import { colors, fonts, GUTTER, radius } from '@/theme'

/** Une question à choix unique : le champ montre la réponse, un panneau montre les autres. */
export function Choice<V extends string | number>({ label, value, options, onChange }: { label: string; value: V; options: readonly { value: V; label: string }[]; onChange: (v: V) => void }) {
  const [open, setOpen] = useState(false)
  const insets = useSafeAreaInsets()
  const current = options.find((o) => o.value === value)?.label ?? ''
  const close = () => setOpen(false)
  return (
    <View style={{ flex: 1 }}>
      <T v="bodyStrong">{label}</T>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${current}`} accessibilityHint="Ouvre les autres réponses" onPress={() => setOpen(true)} style={({ pressed }) => [styles.field, { opacity: pressed ? 0.8 : 1 }]}>
        <T v="body" style={{ flex: 1, color: colors.text }} numberOfLines={1}>
          {current}
        </T>
        <ChevronDown size={18} color={colors.muted} />
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
        <Pressable style={{ flex: 1 }} onPress={close} accessibilityLabel="Fermer" accessibilityRole="button" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]} accessibilityViewIsModal>
          <T v="title3" accessibilityRole="header" style={{ paddingHorizontal: GUTTER, paddingBottom: 6 }}>
            {label}
          </T>
          <ScrollView style={{ maxHeight: 380 }}>
            {options.map((o) => {
              const on = o.value === value
              return (
                <Pressable
                  key={String(o.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={o.label}
                  onPress={() => {
                    onChange(o.value)
                    close()
                  }}
                  style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.surface2 }]}>
                  <T v="body" style={{ flex: 1, color: colors.text, fontFamily: on ? fonts.bold : fonts.regular }}>
                    {o.label}
                  </T>
                  {on ? <Check size={20} color={colors.accent} /> : null}
                </Pressable>
              )
            })}
          </ScrollView>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, marginTop: 8, paddingHorizontal: 16, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.field },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line2, paddingTop: 18 },
  option: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: GUTTER },
})
