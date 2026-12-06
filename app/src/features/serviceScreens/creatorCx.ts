export function useCreatorCx(): boolean {
  try {
    const { useFeature } = require('../../lib/featureFlags') as typeof import('../../lib/featureFlags');
    const brand = useFeature('oorva_brand');
    const creatorCx = useFeature('oorva_cx_creator');
    return brand && creatorCx;
  } catch {
    return false;
  }
}
