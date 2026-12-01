import { useAppearance } from './AppearanceProvider';
import {
  createBrandIdentityState,
  resolveBrandIdentity,
  type BrandContext,
  type ResolvedBrandIdentity,
} from './identity';

export function useBrandIdentity(context: BrandContext): ResolvedBrandIdentity {
  const appearance = useAppearance();
  return resolveBrandIdentity(
    context,
    createBrandIdentityState(
      appearance.brandingEnabled,
      appearance.runtimeEnabled,
      appearance.config,
    ),
  );
}
