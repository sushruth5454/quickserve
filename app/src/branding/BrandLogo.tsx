import {
  Text,
  type ImageStyle,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { useBrandIdentity } from './useBrandIdentity';
import type { BrandContext } from './identity';

const TRIMMED_LOGO_LIGHT = require('../../assets/brand/logo-horizontal-light-trim.png') as number;
const TRIMMED_LOGO_DARK = require('../../assets/brand/logo-horizontal-dark-trim.png') as number;
// Trimmed artwork is 242:62; this is the same glyph size the 180x50 box rendered, scaled up slightly.
const TRIMMED_LOGO_STYLE: ImageStyle = { width: 150, height: 38 };

export interface BrandLogoProps {
  context: BrandContext;
  variant?: 'full' | 'compact';
  colorScheme?: 'light' | 'dark';
  style?: StyleProp<TextStyle>;
  imageStyle?: StyleProp<ImageStyle>;
  /** Edge-trimmed lockup (no transparent padding) so the glyph aligns to the text column. Full variant only. */
  trimmed?: boolean;
  testID?: string;
}

export function BrandLogo({
  context,
  variant = 'full',
  colorScheme = 'light',
  style,
  imageStyle,
  trimmed = false,
  testID,
}: BrandLogoProps) {
  const selectedIdentity = useBrandIdentity(context);
  const assetKey = variant === 'compact'
    ? colorScheme === 'dark' ? 'compactDark' : 'compactLight'
    : colorScheme === 'dark' ? 'logoDark' : 'logoLight';
  const useTrimmed = trimmed && variant === 'full' && selectedIdentity.source === 'bundled';
  const selectedAsset = useTrimmed
    ? colorScheme === 'dark' ? TRIMMED_LOGO_DARK : TRIMMED_LOGO_LIGHT
    : selectedIdentity.source === 'bundled'
      ? selectedIdentity[assetKey]
      : null;

  if (selectedAsset !== null && selectedAsset !== undefined) {
    const { Image } = require('expo-image') as typeof import('expo-image');
    return (
      <Image
        accessible
        accessibilityLabel={selectedIdentity.displayName}
        contentFit="contain"
        contentPosition={useTrimmed ? 'left center' : undefined}
        source={selectedAsset}
        style={imageStyle ?? (useTrimmed ? TRIMMED_LOGO_STYLE : {
          width: variant === 'compact' ? 40 : 180,
          height: variant === 'compact' ? 40 : 50,
        })}
        testID={testID}
      />
    );
  }

  return (
    <Text
      accessible
      accessibilityLabel={selectedIdentity.displayName}
      style={style}
      testID={testID}
    >
      {selectedIdentity.displayName}
    </Text>
  );
}
