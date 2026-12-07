import {
  getSportsBookingStatusLabel,
  getSportsBookingStatusLabelForViewer,
  groupCustomerSportsBookings,
} from '../model';

const NOW = Date.parse('2030-06-01T12:00:00Z');

describe('getSportsBookingStatusLabelForViewer (D-04)', () => {
  it('tells the venue owner a request needs their response', () => {
    expect(getSportsBookingStatusLabelForViewer('requested', 'owner')).toBe('Needs your response');
  });

  it('keeps the waiting copy for the customer and the shared label for other statuses', () => {
    expect(getSportsBookingStatusLabelForViewer('requested', 'customer')).toBe('Waiting for venue');
    expect(getSportsBookingStatusLabelForViewer('requested', 'customer')).toBe(getSportsBookingStatusLabel('requested'));
    expect(getSportsBookingStatusLabelForViewer('accepted', 'owner')).toBe('Confirmed');
  });
});

describe('groupCustomerSportsBookings (D-10)', () => {
  it('groups needs action first, then upcoming accepted bookings, then the rest', () => {
    const bookings = [
      { id: 'past', status: 'accepted', ends_at: '2030-05-01T10:00:00Z' },
      { id: 'upcoming', status: 'accepted', ends_at: '2030-07-01T10:00:00Z' },
      { id: 'requested', status: 'requested', ends_at: '2030-07-02T10:00:00Z' },
      { id: 'declined', status: 'declined', ends_at: '2030-07-03T10:00:00Z' },
    ];

    const grouped = groupCustomerSportsBookings(bookings, NOW);

    expect(grouped.needsAction.map((b) => b.id)).toEqual(['requested']);
    expect(grouped.upcoming.map((b) => b.id)).toEqual(['upcoming']);
    expect(grouped.past.map((b) => b.id)).toEqual(['past', 'declined']);
  });
});
