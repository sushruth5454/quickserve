import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../../theme';
import { Button, type IconName } from './Button';

export interface FooterAction {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
}

export interface FooterActionsProps {
  /** The screen's single primary CTA. */
  primary: FooterAction & { rightIcon?: IconName };
  /** Back or cancel. Rendered as an outline button left of the primary action. */
  secondary?: FooterAction;
  /** Quiet text action under the row (for example "Skip for now"). */
  tertiary?: FooterAction;
  /** Optional message above the buttons (status, read notice). */
  notice?: ReactNode;
  /** `oorva_cx_foundations` opt-in: forwarded to every Button so labels fit narrow footers (CX0-contract.md). */
  cx?: boolean;
}

/**
 * Standard content for `Screen footer` / `StickyFooter` (UX-SYS-005). Every footer uses the same 48 pt `md`
 * buttons, 12 pt gap and 2:1 primary-to-secondary split, so footers no longer differ in height or style.
 */
export function FooterActions({ primary, secondary, tertiary, notice, cx }: FooterActionsProps) {
  const t = useTheme();
  return (
    <View style={{ gap: t.spacing.sm }}>
      {notice}
      <View style={{ flexDirection: 'row', gap: t.spacing.md }}>
        {secondary ? (
          <Button
            title={secondary.title}
            variant="outline"
            size="md"
            onPress={secondary.onPress}
            loading={secondary.loading}
            disabled={secondary.disabled}
            accessibilityLabel={secondary.accessibilityLabel}
            cx={cx}
            style={{ flex: 1 }}
          />
        ) : null}
        <Button
          title={primary.title}
          size="md"
          rightIcon={primary.rightIcon}
          onPress={primary.onPress}
          loading={primary.loading}
          disabled={primary.disabled}
          accessibilityLabel={primary.accessibilityLabel}
          cx={cx}
          style={{ flex: secondary ? 2 : 1 }}
        />
      </View>
      {tertiary ? (
        <Button
          title={tertiary.title}
          variant="ghost"
          size="sm"
          onPress={tertiary.onPress}
          loading={tertiary.loading}
          disabled={tertiary.disabled}
          accessibilityLabel={tertiary.accessibilityLabel}
          cx={cx}
        />
      ) : null}
    </View>
  );
}
