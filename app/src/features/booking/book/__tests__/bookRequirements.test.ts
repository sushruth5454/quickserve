import { openBookRequirements } from '../bookRequirements';

describe('openBookRequirements', () => {
  it('lists every open requirement in page order', () => {
    expect(openBookRequirements({ description: '  ', scheduledAt: undefined, hasAddress: false }).map((item) => item.key))
      .toEqual(['issue', 'time', 'address']);
  });

  it('is empty when all inputs are present', () => {
    expect(openBookRequirements({ description: 'Leak', scheduledAt: new Date(), hasAddress: true })).toEqual([]);
  });

  it('lists only what is missing', () => {
    expect(openBookRequirements({ description: 'Leak', scheduledAt: undefined, hasAddress: true }).map((item) => item.key))
      .toEqual(['time']);
  });
});
