export type BookRequirementKey = 'issue' | 'time' | 'address';

export interface OpenRequirement {
  key: BookRequirementKey;
  label: string;
}

/** Same inputs as the controller blocker, listed in page order so none is hidden behind another. */
export function openBookRequirements(input: {
  description: string;
  scheduledAt: Date | null | undefined;
  hasAddress: boolean;
}): OpenRequirement[] {
  const open: OpenRequirement[] = [];
  if (!input.description.trim()) open.push({ key: 'issue', label: 'Describe the issue' });
  if (input.scheduledAt === undefined) open.push({ key: 'time', label: 'Pick a time slot' });
  if (!input.hasAddress) open.push({ key: 'address', label: 'Add your full address' });
  return open;
}
