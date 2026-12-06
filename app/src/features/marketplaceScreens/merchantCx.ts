import { useAppFeatureFlags } from '../../lib/featureFlags';

export const MERCHANT_CX_SWITCH = 'oorva_cx_merchant';

/** WP-CX8 gate: Oorva brand and the shops/merchant switch are both ON. OFF renders the legacy screens unchanged. */
export function isMerchantCxOn(isOn: (key: string) => boolean): boolean {
  return isOn('oorva_brand') && isOn(MERCHANT_CX_SWITCH);
}

export function useMerchantCx(): boolean {
  const flags = useAppFeatureFlags();
  return isMerchantCxOn(flags.isOn);
}
