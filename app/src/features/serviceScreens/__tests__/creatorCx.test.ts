const mockFlags: Record<string, boolean> = { oorva_brand: true, oorva_cx_creator: true };

jest.mock('../../../lib/featureFlags', () => ({ useFeature: (key: string) => mockFlags[key] === true }));

import { useCreatorCx } from '../creatorCx';

describe('useCreatorCx', () => {
  afterEach(() => {
    mockFlags.oorva_brand = true;
    mockFlags.oorva_cx_creator = true;
  });

  it('is ON when Oorva brand and the creator CX switch are both on', () => {
    expect(useCreatorCx()).toBe(true);
  });

  it('is OFF when the creator CX kill switch is off, so legacy rendering is kept', () => {
    mockFlags.oorva_cx_creator = false;
    expect(useCreatorCx()).toBe(false);
  });

  it('is OFF when Oorva brand is off', () => {
    mockFlags.oorva_brand = false;
    expect(useCreatorCx()).toBe(false);
  });
});
