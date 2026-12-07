import { reviewActionFor, reviewReadOnlyExplanation } from '../capabilities';
import { bookingDetailSectionOrder } from '../BookingDetailScreen';

jest.mock('../../../components/schedule', () => ({ DateField: () => null, ScheduleSummary: () => null, SlotPicker: () => null }));

describe('Leave review deep link ordering', () => {
  it('moves the customer review form directly under the status when review=1', () => {
    const order = bookingDetailSectionOrder(true, false, true);
    expect(order.indexOf('customerReview')).toBeLessThan(order.indexOf('earnedCoins'));
    expect(order.slice(0, 3)).toEqual(['readback', 'status', 'customerReview']);
  });

  it('keeps the default order when review is not requested', () => {
    expect(bookingDetailSectionOrder(true, false, false)).toEqual(bookingDetailSectionOrder(true, false));
    const order = bookingDetailSectionOrder(true, false);
    expect(order.indexOf('customerReview')).toBeGreaterThan(order.indexOf('earnedCoins'));
  });
});

describe('server-authoritative review eligibility', () => {
  it('closedEligible offers a review when the server allows it', () => {
    const state = {
      status: 'closed',
      can_review: true,
      review_id: null,
    };

    expect(reviewActionFor(state)).toBe('leave');
  });

  it('alreadyReviewed offers a read-only review view instead of another prompt', () => {
    expect(reviewActionFor({
      can_review: false,
      review_id: 'review-1',
    })).toBe('view');
  });

  it('unpaidAndPackIneligible does not infer eligibility from booking presentation', () => {
    const state = {
      status: 'completed',
      packageLabel: 'Paid package',
      can_review: false,
      review_id: null,
      review_reason: 'booking_not_paid_in_app',
    };

    expect(reviewActionFor(state)).toBeNull();
    expect(reviewReadOnlyExplanation(state.review_reason)).toBe(
      'This booking does not currently meet the requirements for an in-app review.',
    );
  });

  it('otherRole cannot leave a review', () => {
    const state = {
      can_review: false,
      review_id: null,
      review_reason: 'customer_required',
    };

    expect(reviewActionFor(state)).toBeNull();
    expect(reviewReadOnlyExplanation(state.review_reason)).toBe(
      'Only the booking customer can leave a review.',
    );
  });
});
