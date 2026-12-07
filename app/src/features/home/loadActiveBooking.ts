import { activeStatuses } from '../../components/status';
import { listMyBookings, listMyBookingsPage } from '../../lib/api';
import { isPerfClientEfficiencyEnabled } from '../../lib/perfClientEfficiency';

export type ActiveBookingRow = Awaited<ReturnType<typeof listMyBookings>>[number];

/** The single active booking Home shows. With the switch ON the server returns only that row. */
export async function loadActiveBooking(): Promise<ActiveBookingRow | null> {
  if (!isPerfClientEfficiencyEnabled()) {
    const bookings = await listMyBookings();
    return bookings.find((booking) => activeStatuses.includes(booking.status) && booking.status !== 'pending_payment') ?? null;
  }
  const page = await listMyBookingsPage({ activeOnly: true, limit: 1 });
  return page.bookings[0] ?? null;
}
