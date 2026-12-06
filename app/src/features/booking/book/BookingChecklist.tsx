import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import { Text } from '../../../components/ui';
import { useTheme } from '../../../theme';

export interface BookingRequirement {
  key: string;
  label: string;
  onPress: () => void;
}

/** `oorva_cx_booking`: every open requirement behind a disabled pay button; each item jumps to its field. */
export function BookingChecklist({ items }: { items: BookingRequirement[] }) {
  const t = useTheme();
  if (!items.length) return null;
  return (
    <View testID="booking-checklist" accessibilityLabel={`${items.length} to finish before you can pay`} style={{ gap: 2 }}>
      <Text variant="captionStrong" color="warningText">
        {items.length === 1 ? '1 thing left before you can pay' : `${items.length} things left before you can pay`}
      </Text>
      {items.map((item) => (
        <Pressable
          key={item.key}
          testID={`booking-checklist-${item.key}`}
          accessibilityRole="button"
          accessibilityLabel={item.label}
          accessibilityHint="Goes to this part of the form"
          onPress={item.onPress}
          style={({ pressed }) => ({
            minHeight: 44,
            flexDirection: 'row',
            alignItems: 'center',
            gap: t.spacing.sm,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Ionicons name="ellipse-outline" size={16} color={t.colors.warningText} />
          <Text variant="footnote" style={{ flex: 1 }}>
            {item.label}
          </Text>
          <Ionicons name="chevron-forward" size={16} color={t.colors.muted} />
        </Pressable>
      ))}
    </View>
  );
}
