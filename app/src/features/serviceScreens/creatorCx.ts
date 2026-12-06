import { useFeature } from '../../lib/featureFlags';

export function useCreatorCx(): boolean {
  const brand = useFeature('oorva_brand');
  const creatorCx = useFeature('oorva_cx_creator');
  return brand && creatorCx;
}
