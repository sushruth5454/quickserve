import { getVenueActionSummary } from '../bookingSummary';

describe('getVenueActionSummary', () => {
  it('leads with requests that need a response', () => {
    expect(getVenueActionSummary({ requests: [1], current: [1, 2], upcoming: [] }))
      .toBe('1 request needs a response · 2 in progress now');
    expect(getVenueActionSummary({ requests: [1, 2], current: [], upcoming: [1] }))
      .toBe('2 requests need a response · 1 upcoming');
  });

  it('states when nothing needs attention', () => {
    expect(getVenueActionSummary({ requests: [], current: [], upcoming: [] }))
      .toBe('Nothing needs your attention right now');
  });
});
