import { scrubRoute, scrubText } from '../clientErrors/scrub';

describe('scrubText', () => {
  it('redacts email, phone and UPI handles', () => {
    expect(scrubText('contact ravi.k@example.com', 500)).toBe('contact [email]');
    expect(scrubText('call 9876543210 now', 500)).toBe('call [phone] now');
    expect(scrubText('call +91 98765 43210', 500)).toBe('call [phone]');
    expect(scrubText('pay ravi@okaxis', 500)).toBe('pay [upi]');
  });

  it('redacts card-like digit runs, with or without separators', () => {
    expect(scrubText('card 4111111111111111', 500)).toBe('card [number]');
    expect(scrubText('card 4111 1111 1111 1111', 500)).toBe('card [number]');
    expect(scrubText('card 4111-1111-1111-1111', 500)).toBe('card [number]');
  });

  it('redacts JWTs and bearer tokens', () => {
    expect(scrubText('token eyJhbGciOi.abcdefgh.ijklmnop', 500)).toBe('token [jwt]');
    expect(scrubText('Authorization: Bearer abc.def-ghi', 500)).toBe('Authorization: Bearer [token]');
  });

  it('keeps Razorpay-style ids so support can look them up', () => {
    const text = 'payment pay_Oa1Bc2Dd3Ef4Gh failed for order_Qz9Xy8Wv7Uu6Tt';
    expect(scrubText(text, 500)).toBe(text);
  });

  it('truncates to the requested length', () => {
    expect(scrubText('abcdefghij', 4)).toBe('abcd');
  });
});

describe('scrubRoute', () => {
  it('drops query strings and fragments', () => {
    expect(scrubRoute('/bookings/detail?token=secret#x')).toBe('/bookings/detail');
  });

  it('returns null for empty routes', () => {
    expect(scrubRoute('')).toBeNull();
    expect(scrubRoute('?only=query')).toBeNull();
    expect(scrubRoute(null)).toBeNull();
  });
});
