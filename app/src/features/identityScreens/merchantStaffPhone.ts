import { normalizeIndianPhone } from '../../lib/phone';
import type { MerchantRole } from '../merchantStaff/api';

export type StaffPhoneStatus = 'added' | 'already_member' | 'no_account';

export const STAFF_PHONE_INVALID_MESSAGE = 'Enter a valid 10-digit Indian mobile number.';

const STATUS_MESSAGES: Record<StaffPhoneStatus, string> = {
  added: 'Staff access added',
  already_member: 'They already have this access',
  no_account: 'They need an Oorva account first',
};

export function staffPhoneStatusMessage(status: StaffPhoneStatus): string {
  return STATUS_MESSAGES[status];
}

function isStaffPhoneStatus(value: unknown): value is StaffPhoneStatus {
  return value === 'added' || value === 'already_member' || value === 'no_account';
}

/** Adds an existing account to the owner's business by phone; the phone is resolved only inside the server function. */
export async function addBusinessMemberByPhone(
  ownerId: string,
  phone: string,
  role: Exclude<MerchantRole, 'owner'>,
): Promise<StaffPhoneStatus> {
  const normalized = normalizeIndianPhone(phone);
  if (!normalized) throw new Error(STAFF_PHONE_INVALID_MESSAGE);
  const { supabase } = require('../../lib/supabase') as typeof import('../../lib/supabase');
  const { data, error } = await supabase.rpc('add_business_member_by_phone', {
    p_owner_id: ownerId,
    p_phone: normalized,
    p_role: role,
  });
  if (error) throw new Error(error.message);
  if (!isStaffPhoneStatus(data)) throw new Error('The server returned an unexpected staff result.');
  return data;
}
