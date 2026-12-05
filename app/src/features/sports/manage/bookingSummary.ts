import type { SportsVenueBookingSections } from '../model';

export function getVenueActionSummary(
  sections: Pick<SportsVenueBookingSections<unknown>, 'requests' | 'current' | 'upcoming'>,
): string {
  const parts: string[] = [];
  const requests = sections.requests.length;
  if (requests > 0) parts.push(`${requests} ${requests === 1 ? 'request needs' : 'requests need'} a response`);
  if (sections.current.length > 0) parts.push(`${sections.current.length} in progress now`);
  if (sections.upcoming.length > 0) parts.push(`${sections.upcoming.length} upcoming`);
  return parts.length > 0 ? parts.join(' · ') : 'Nothing needs your attention right now';
}
