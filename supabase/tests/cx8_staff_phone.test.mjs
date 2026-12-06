import { randomUUID } from 'node:crypto';
import { createHarness } from './harness.mjs';
import { as, db } from './r1-test-harness.mjs';

const flagKeys = ['merchant_staff', 'oorva_brand', 'oorva_cx_merchant'];
const originalFlags = (await db.query(
  'select key, enabled from public.feature_flags where key = any($1::text[])',
  [flagKeys],
)).rows;
const { ok, scenario, finish } = createHarness({
  cleanup: async () => {
    for (const flag of originalFlags) {
      await db.query(
        'update public.feature_flags set enabled = $2::boolean where key = $1::text',
        [flag.key, flag.enabled],
      );
    }
  },
});
const check = (condition, label, actual) => ok(condition, `${label}; actual=${JSON.stringify(actual)}`);

async function setFlags({ staff = true, brand = true, merchant = true } = {}) {
  await db.query(`
    update public.feature_flags
       set enabled = case key
         when 'merchant_staff' then $1::boolean
         when 'oorva_brand' then $2::boolean
         when 'oorva_cx_merchant' then $3::boolean
         else enabled
       end
     where key = any($4::text[])
  `, [staff, brand, merchant, flagKeys]);
}

// Supabase stores auth.users.phone as digits without "+".
async function makeUser(phone) {
  const id = randomUUID();
  await db.query(`
    insert into auth.users (id, phone, raw_user_meta_data)
    values ($1::uuid, $2::text, '{}'::jsonb)
  `, [id, phone]);
  return id;
}

async function makeShop(ownerId) {
  await db.query(`
    insert into public.shops (owner_id, name, description, address_line, city, area, lat, lng, gstin, status)
    values ($1::uuid, 'CX8 Shop', 'CX8 shop', '1 Road', 'Vijayawada', 'Benz Circle', 16.5, 80.6, null, 'verified')
  `, [ownerId]);
}

async function addByPhone(uid, ownerId, phone, role = 'staff') {
  return (await as(
    uid,
    'authenticated',
    'select public.add_business_member_by_phone($1::uuid, $2::text, $3::text) as status',
    [ownerId, phone, role],
  ))[0].status;
}

async function failure(promise) {
  try {
    await promise;
    return null;
  } catch (error) {
    return String(error?.message ?? error);
  }
}

async function member(ownerId, memberId) {
  return (await db.query(
    'select role, active from public.business_members where owner_id = $1::uuid and member_id = $2::uuid',
    [ownerId, memberId],
  )).rows[0] ?? null;
}

async function memberCount(ownerId) {
  return Number((await db.query(
    'select count(*)::int as n from public.business_members where owner_id = $1::uuid',
    [ownerId],
  )).rows[0].n);
}

const suffix = () => String(Math.floor(Math.random() * 9e7) + 1e7);

await scenario('CX8-STAFF-PHONE: authorised owner adds, repeats and changes role by phone', async () => {
  await setFlags();
  const owner = await makeUser(`9199${suffix()}`);
  await makeShop(owner);
  const phone10 = `98${suffix()}`;
  const staffUser = await makeUser(`91${phone10}`);

  const first = await addByPhone(owner, owner, ` +91 ${phone10.slice(0, 5)} ${phone10.slice(5)} `, 'staff');
  check(first === 'added', 'new member added using a formatted +91 number', first);
  check(JSON.stringify(await member(owner, staffUser)) === JSON.stringify({ role: 'staff', active: true }), 'membership row created', await member(owner, staffUser));

  const again = await addByPhone(owner, owner, phone10, 'staff');
  check(again === 'already_member', 'same active member and role reports already_member', again);

  const promoted = await addByPhone(owner, owner, `91${phone10}`, 'manager');
  check(promoted === 'added', 'role change reports added', promoted);
  check((await member(owner, staffUser))?.role === 'manager', 'role updated to manager', await member(owner, staffUser));

  await db.query('update public.business_members set active = false where owner_id = $1::uuid and member_id = $2::uuid', [owner, staffUser]);
  const reactivated = await addByPhone(owner, owner, phone10, 'manager');
  check(reactivated === 'added' && (await member(owner, staffUser))?.active === true, 'inactive member is reactivated', reactivated);
});

await scenario('CX8-STAFF-PHONE: unknown number returns no_account and creates nothing', async () => {
  await setFlags();
  const owner = await makeUser(`9199${suffix()}`);
  await makeShop(owner);
  const status = await addByPhone(owner, owner, `97${suffix()}`);
  check(status === 'no_account', 'unknown phone returns the generic no_account status', status);
  check(await memberCount(owner) === 0, 'no membership created for an unknown phone', await memberCount(owner));
  const audit = (await db.query(
    "select outcome, member_id from public.business_member_phone_attempts where actor_id = $1::uuid",
    [owner],
  )).rows;
  check(audit.length === 1 && audit[0].outcome === 'no_account' && audit[0].member_id === null, 'attempt audited without any phone', audit);
});

await scenario('CX8-STAFF-PHONE: unauthorised callers get the same error whether or not the phone has an account', async () => {
  await setFlags();
  const owner = await makeUser(`9199${suffix()}`);
  await makeShop(owner);
  const knownPhone = `96${suffix()}`;
  await makeUser(`91${knownPhone}`);
  const stranger = await makeUser(`9198${suffix()}`);
  const manager = await makeUser(`9197${suffix()}`);
  await db.query("insert into public.business_members (owner_id, member_id, role, active) values ($1::uuid, $2::uuid, 'manager', true)", [owner, manager]);

  const known = await failure(addByPhone(stranger, owner, knownPhone));
  const unknown = await failure(addByPhone(stranger, owner, `95${suffix()}`));
  check(known === 'owner only' && unknown === 'owner only', 'stranger is rejected identically for known and unknown numbers', { known, unknown });
  const managerAttempt = await failure(addByPhone(manager, owner, knownPhone));
  check(managerAttempt === 'owner only', 'a manager cannot add staff', managerAttempt);
  check(await memberCount(owner) === 1, 'no membership created by unauthorised callers', await memberCount(owner));
  const noAudit = (await db.query('select count(*)::int as n from public.business_member_phone_attempts where actor_id = any($1::uuid[])', [[stranger, manager]])).rows[0].n;
  check(noAudit === 0, 'unauthorised attempts do not reach the lookup or the attempt log', noAudit);

  const anon = await failure(as(null, 'anon', 'select public.add_business_member_by_phone($1::uuid, $2::text, $3::text)', [owner, knownPhone, 'staff']));
  check(anon !== null && /permission denied/i.test(anon), 'anon cannot execute the function', anon);
  const noUid = await failure(as(null, 'authenticated', 'select public.add_business_member_by_phone($1::uuid, $2::text, $3::text)', [owner, knownPhone, 'staff']));
  check(noUid !== null && /not authenticated/i.test(noUid), 'authenticated role without a user is rejected', noUid);
});

await scenario('CX8-STAFF-PHONE: oorva_cx_merchant, oorva_brand and merchant_staff switches gate the RPC server-side', async () => {
  const owner = await makeUser(`9199${suffix()}`);
  await makeShop(owner);
  const phone10 = `94${suffix()}`;
  const target = await makeUser(`91${phone10}`);

  await setFlags({ merchant: false });
  const merchantOff = await failure(addByPhone(owner, owner, phone10));
  check(merchantOff === 'adding staff by phone is unavailable', 'oorva_cx_merchant OFF rejects the call', merchantOff);

  await setFlags({ brand: false });
  const brandOff = await failure(addByPhone(owner, owner, phone10));
  check(brandOff === 'adding staff by phone is unavailable', 'parent oorva_brand OFF rejects the call', brandOff);

  await setFlags({ staff: false });
  const staffOff = await failure(addByPhone(owner, owner, phone10));
  check(staffOff === 'merchant staff is disabled', 'merchant_staff OFF rejects the call', staffOff);
  check(await member(owner, target) === null, 'nothing was added while a switch was OFF', await member(owner, target));

  await setFlags({ merchant: false });
  await as(owner, 'authenticated', 'select public.add_business_member($1::uuid, $2::uuid, $3::text)', [owner, target, 'staff']);
  check((await member(owner, target))?.role === 'staff', 'the UUID path keeps working with the switch OFF', await member(owner, target));
});

await scenario('CX8-STAFF-PHONE: input validation', async () => {
  await setFlags();
  const owner = await makeUser(`9199${suffix()}`);
  await makeShop(owner);
  for (const phone of ['', '12345', '5123456789', '+1 555 123 4567', null]) {
    const message = await failure(addByPhone(owner, owner, phone));
    check(message === 'enter a valid 10-digit Indian mobile number', `invalid phone ${JSON.stringify(phone)} is rejected`, message);
  }
  const badRole = await failure(addByPhone(owner, owner, `93${suffix()}`, 'owner'));
  check(badRole === 'staff role must be manager or staff', 'owner role cannot be granted', badRole);
  const ownPhone = `92${suffix()}`;
  const ownerWithPhone = await makeUser(`91${ownPhone}`);
  await makeShop(ownerWithPhone);
  const self = await failure(addByPhone(ownerWithPhone, ownerWithPhone, ownPhone));
  check(self === 'member must be a different existing user', 'owner cannot add themselves', self);
  const noBusiness = await makeUser(`9196${suffix()}`);
  const missing = await failure(addByPhone(noBusiness, noBusiness, `93${suffix()}`));
  check(missing === 'business owner not found', 'a user without a business cannot use the RPC', missing);
});

await scenario('CX8-STAFF-PHONE: rate limit and log privacy', async () => {
  await setFlags();
  const owner = await makeUser(`9199${suffix()}`);
  await makeShop(owner);
  for (let i = 0; i < 20; i += 1) {
    const status = await addByPhone(owner, owner, `9${(500000000 + i).toString()}`);
    if (status !== 'no_account') throw new Error(`unexpected status ${status} at attempt ${i}`);
  }
  const limited = await failure(addByPhone(owner, owner, '9500000099'));
  check(limited === 'too many attempts, try again later', 'the 21st lookup within an hour is rejected', limited);
  const columns = (await db.query(`
    select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'business_member_phone_attempts'
     order by column_name
  `)).rows.map((row) => row.column_name);
  check(!columns.some((name) => /phone|digits/.test(name)), 'attempt log never stores the phone number', columns);
  const direct = await failure(as(owner, 'authenticated', 'select * from public.business_member_phone_attempts'));
  check(direct !== null && /permission denied/i.test(direct), 'clients cannot read the attempt log', direct);
});

finish();
