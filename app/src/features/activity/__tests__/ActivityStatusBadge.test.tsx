jest.mock('../../../components/ui', () => ({ Badge: () => null }));

import { activityStatusPresentation } from '../ActivityStatusBadge';

describe('activityStatusPresentation', () => {
  it('maps every segment status to one sentence-case label and tone', () => {
    expect(activityStatusPresentation('open')).toEqual({ label: 'Open', tone: 'success' });
    expect(activityStatusPresentation('booked')).toEqual({ label: 'Booked', tone: 'success' });
    expect(activityStatusPresentation('cancelled')).toEqual({ label: 'Cancelled', tone: 'danger' });
    expect(activityStatusPresentation('in_progress')).toEqual({ label: 'In progress', tone: 'neutral' });
    expect(activityStatusPresentation('')).toEqual({ label: 'Unknown', tone: 'neutral' });
  });
});
