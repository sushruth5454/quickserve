const mockRpc = jest.fn();

jest.doMock('../../../lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

const {
  addBusinessMemberByPhone,
  staffPhoneStatusMessage,
  STAFF_PHONE_INVALID_MESSAGE,
} = require('../merchantStaffPhone') as typeof import('../merchantStaffPhone');

beforeEach(() => mockRpc.mockReset());

describe('E-07 add staff by phone helper', () => {
  it('normalises the phone and sends only owner, phone and role to the server function', async () => {
    mockRpc.mockResolvedValue({ data: 'added', error: null });
    await expect(addBusinessMemberByPhone('owner-1', '98765 43210', 'staff')).resolves.toBe('added');
    expect(mockRpc).toHaveBeenCalledWith('add_business_member_by_phone', {
      p_owner_id: 'owner-1',
      p_phone: '+919876543210',
      p_role: 'staff',
    });
  });

  it('rejects an invalid phone before any server call', async () => {
    await expect(addBusinessMemberByPhone('owner-1', '12345', 'manager')).rejects.toThrow(STAFF_PHONE_INVALID_MESSAGE);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it.each(['already_member', 'no_account'] as const)('passes through the %s status', async (status) => {
    mockRpc.mockResolvedValue({ data: status, error: null });
    await expect(addBusinessMemberByPhone('owner-1', '+919876543210', 'manager')).resolves.toBe(status);
  });

  it('surfaces a server error and refuses an unknown status', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'owner only' } });
    await expect(addBusinessMemberByPhone('owner-1', '9876543210', 'staff')).rejects.toThrow('owner only');
    mockRpc.mockResolvedValueOnce({ data: 'someone-else', error: null });
    await expect(addBusinessMemberByPhone('owner-1', '9876543210', 'staff')).rejects.toThrow('unexpected');
  });

  it('shows the honest no-account message without offering an invite', () => {
    expect(staffPhoneStatusMessage('no_account')).toBe('They need an Oorva account first');
    expect(staffPhoneStatusMessage('already_member')).toBe('They already have this access');
    expect(staffPhoneStatusMessage('added')).toBe('Staff access added');
  });
});
