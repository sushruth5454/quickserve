import { Badge, type Tone } from '../../components/ui';

export function activityStatusPresentation(status: string): { label: string; tone: Tone } {
  const text = status.replace(/_/g, ' ').trim().toLowerCase();
  const label = text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Unknown';
  switch (text) {
    case 'open':
    case 'booked':
    case 'confirmed':
      return { label, tone: 'success' };
    case 'expired':
    case 'cancelled':
    case 'declined':
      return { label, tone: 'danger' };
    case 'requested':
    case 'pending':
      return { label, tone: 'primary' };
    default:
      return { label, tone: 'neutral' };
  }
}

export function ActivityStatusBadge({ status }: { status: string }) {
  const { label, tone } = activityStatusPresentation(status);
  return <Badge label={label} tone={tone} />;
}
