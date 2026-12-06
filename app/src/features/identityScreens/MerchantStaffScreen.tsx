import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, ErrorState, Header, InlineAlert, Input, Screen, Skeleton, Text, useConfirm, useToast } from '../../components/ui';
import { useBrandIdentity } from '../../branding/useBrandIdentity';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { useAuth } from '../../lib/auth';
import { normalizeIndianPhone } from '../../lib/phone';
import { isMerchantCxOn } from '../marketplaceScreens/merchantCx';
import {
  addBusinessMemberByPhone,
  STAFF_PHONE_INVALID_MESSAGE,
  staffPhoneStatusMessage,
} from './merchantStaffPhone';
import {
  addBusinessMember,
  listBusinessMembers,
  removeBusinessMember,
  type BusinessMember,
  type MerchantRole,
} from '../merchantStaff/api';
import { useTheme } from '../../theme';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Business staff could not be loaded.';
}

function useConfirmOrReject(): ReturnType<typeof useConfirm> {
  const fallback: ReturnType<typeof useConfirm> = async () => false;
  const useConfirmationHook = useConfirm as unknown as (() => ReturnType<typeof useConfirm>) | undefined;
  return (useConfirmationHook ?? (() => fallback))();
}

interface StaffReadState {
  userId: string | null;
  value: BusinessMember[] | null;
  error: string | null;
  loading: boolean;
  refreshing: boolean;
}

function useMerchantStaffController() {
  const toast = useToast();
  const confirm = useConfirmOrReject();
  const brandName = useBrandIdentity('account').displayName;
  const { userId, loading: authLoading } = useAuth();
  const flags = useAppFeatureFlags();
  const enabled = flags.isOn('merchant_staff');
  const businessStaffUx = flags.isOn('oorva_brand') && flags.isOn('oorva_business_staff_ux');
  const cx = isMerchantCxOn(flags.isOn);
  const [memberId, setMemberId] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [role, setRole] = useState<Exclude<MerchantRole, 'owner'>>('staff');
  const [read, setRead] = useState<StaffReadState>({
    userId: null,
    value: null,
    error: null,
    loading: false,
    refreshing: false,
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestSequence = useRef(0);

  const load = useCallback(async () => {
    if (!enabled || !userId) return;
    const request = ++requestSequence.current;
    setRead((current) => {
      const sameUser = current.userId === userId;
      const value = sameUser ? current.value : null;
      return {
        userId,
        value,
        error: sameUser ? current.error : null,
        loading: value === null,
        refreshing: value !== null,
      };
    });
    try {
      const value = await listBusinessMembers(userId);
      if (request !== requestSequence.current) return;
      setRead({ userId, value, error: null, loading: false, refreshing: false });
    } catch (error) {
      if (request !== requestSequence.current) return;
      setRead((current) => ({
        userId,
        value: current.userId === userId ? current.value : null,
        error: errorMessage(error),
        loading: false,
        refreshing: false,
      }));
    }
  }, [enabled, userId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const currentRead = read.userId === userId ? read : {
    userId,
    value: null,
    error: null,
    loading: false,
    refreshing: false,
  };
  const canManage = enabled && !!userId && currentRead.value !== null && !currentRead.error;

  const add = async () => {
    if (!canManage || !memberId.trim() || busy || !userId) return;
    setBusy(true);
    setActionError(null);
    try {
      await addBusinessMember(userId, memberId.trim(), role);
      setMemberId('');
      await load();
      toast({ message: 'Staff access added', tone: 'success' });
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const addByPhone = async () => {
    if (!canManage || busy || !userId) return;
    if (!normalizeIndianPhone(phone)) {
      setPhoneError(STAFF_PHONE_INVALID_MESSAGE);
      return;
    }
    setBusy(true);
    setActionError(null);
    setPhoneError(null);
    setNotice(null);
    try {
      const status = await addBusinessMemberByPhone(userId, phone, role);
      if (status === 'no_account') {
        setNotice(staffPhoneStatusMessage(status));
        return;
      }
      setPhone('');
      await load();
      toast({ message: staffPhoneStatusMessage(status), tone: 'success' });
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (member: BusinessMember) => {
    if (!canManage || !userId || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      const confirmed = await confirm({
        title: 'Remove business access?',
        message: cx
          ? `Remove ${member.full_name || `${brandName} user`} from all businesses you own?`
          : `Remove ${member.full_name || `${brandName} user`} (${member.member_id}) from all businesses owned by ${userId}?`,
        confirmLabel: 'Remove access',
        cancelLabel: 'Keep access',
        destructive: true,
      });
      if (!confirmed) return;
      await removeBusinessMember(userId, member.member_id);
      await load();
      toast({ message: 'Staff access removed', tone: 'success' });
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return {
    actionError,
    add,
    addByPhone,
    authLoading,
    brandName,
    busy,
    businessStaffUx,
    canManage,
    cx,
    enabled,
    load,
    memberId,
    members: currentRead.value,
    notice,
    phone,
    phoneError,
    readError: currentRead.error,
    refreshing: currentRead.refreshing,
    remove,
    role,
    setMemberId,
    setPhone: (value: string) => { setPhone(value); setPhoneError(null); setNotice(null); },
    setRole,
    userId,
  };
}

export default function MerchantStaffScreen() {
  const t = useTheme();
  const state = useMerchantStaffController();
  const title = state.businessStaffUx ? 'Owner-wide business access' : 'Business staff';

  if (!state.enabled) {
    return (
      <Screen header={<Header title={title} onBack={() => router.back()} />}>
        <InlineAlert message="Staff accounts are turned off right now." />
      </Screen>
    );
  }

  if (!state.userId && !state.authLoading) {
    return (
      <Screen header={<Header title={title} onBack={() => router.back()} />}>
        <ErrorState message="Sign in to manage business staff." />
      </Screen>
    );
  }

  if (state.members === null && state.readError) {
    return (
      <Screen header={<Header title={title} onBack={() => router.back()} />}>
        <ErrorState message={state.readError} onRetry={() => void state.load()} />
      </Screen>
    );
  }

  return (
    <Screen header={<Header cx={state.cx} title={title} subtitle={`Manage access for existing ${state.brandName} users`} onBack={() => router.back()} />} gap={t.spacing.md}>
      {state.actionError ? <InlineAlert message={state.actionError} /> : null}
      <Text variant="footnote" color="muted">
        Membership is owner-wide: each member’s access covers all businesses owned by the business owner, not one shop or venue.
      </Text>
      {state.members !== null && state.refreshing ? <Text variant="caption" color="muted">Refreshing staff access…</Text> : null}
      {state.members !== null && state.readError ? (
        <InlineAlert
          tone="warning"
          title="Showing the last successful staff list"
          message={state.readError}
          actionLabel="Retry"
          onAction={() => void state.load()}
        />
      ) : null}
      {state.members === null ? (
        <Skeleton height={76} radius={t.radii.lg} />
      ) : (
        <>
          {state.canManage ? (state.cx ? (
            <Card gap={t.spacing.md}>
              <Text variant="title3">Add staff by phone number</Text>
              <Text variant="footnote" color="muted">
                Enter the mobile number of someone who already has an {state.brandName} account. This does not send a text or invitation link.
              </Text>
              <Input
                label="Mobile number"
                value={state.phone}
                onChangeText={state.setPhone}
                prefix="+91"
                keyboardType="phone-pad"
                autoComplete="tel"
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={16}
                placeholder="98765 43210"
                error={state.phoneError}
              />
              <ViewRole role={state.role} onChange={state.setRole} cx />
              {state.notice ? <InlineAlert tone="info" message={state.notice} /> : null}
              <Button cx title="Add staff access" onPress={() => void state.addByPhone()} loading={state.busy} disabled={state.busy || !state.phone.trim()} />
              <Text variant="caption" color="muted">
                After access is added, staff can open Business work from their account.
              </Text>
            </Card>
          ) : (
            <Card gap={t.spacing.md}>
              <Text variant="title3">Add an existing user</Text>
              <Text variant="footnote" color="muted">
                Enter their {state.brandName} user ID. This does not send an email, text, or invitation link.
              </Text>
              <Text variant="caption" color="muted">
                After access is added, staff can open the Business work screen at /merchant-work.
              </Text>
              <Input
                label={`${state.brandName} user ID`}
                value={state.memberId}
                onChangeText={state.setMemberId}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={36}
                placeholder="User UUID"
              />
              <ViewRole role={state.role} onChange={state.setRole} />
              <Button title="Add staff access" onPress={() => void state.add()} loading={state.busy} disabled={state.busy || !state.memberId.trim()} />
            </Card>
          )) : null}
          <Text variant="title3">Members (current and inactive)</Text>
          {state.members.length ? state.members.map((member) => (
            <Card key={member.member_id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Text variant="calloutStrong">{member.full_name || `${state.brandName} user`}</Text>
                {state.cx
                  ? <Text variant="caption" color="muted">{member.role} · {member.active ? 'Active' : 'Inactive'}</Text>
                  : <Text variant="caption" color="muted">{member.role} · {member.active ? 'Active' : 'Inactive'} · {member.member_id}</Text>}
                <Text variant="caption" color="muted">Rights: {getMemberRoleRights(member.role)}</Text>
              </View>
              {state.canManage && member.active ? (
                <Button title="Remove" size="sm" variant="ghost" loading={state.busy} onPress={() => void state.remove(member)} />
              ) : null}
            </Card>
          )) : state.readError
            ? null
            : <Text variant="footnote" color="muted">No staff members yet.</Text>}
        </>
      )}
    </Screen>
  );
}

function getMemberRoleRights(role: MerchantRole): string {
  if (role === 'manager') {
    return 'View jobs, RFQs and chat; send quotes. Cannot manage members, payouts, prices or verification.';
  }
  if (role === 'staff') return 'View jobs, RFQs and chat; cannot send quotes or change owner settings.';
  return 'Owner account.';
}

function ViewRole({ role, onChange, cx }: { role: Exclude<MerchantRole, 'owner'>; onChange: (value: Exclude<MerchantRole, 'owner'>) => void; cx?: boolean }) {
  const t = useTheme();
  return (
    <Card gap={t.spacing.sm} variant="outlined">
      <Text variant="captionStrong">Role</Text>
      <Button cx={cx} title="Staff · view jobs, RFQs and chat" variant={role === 'staff' ? 'secondary' : 'outline'} onPress={() => onChange('staff')} />
      <Button cx={cx} title="Manager · staff access plus quotes" variant={role === 'manager' ? 'secondary' : 'outline'} onPress={() => onChange('manager')} />
      <Text variant="caption" color="muted">
        Managers cannot manage members, payouts, prices, or verification.
      </Text>
    </Card>
  );
}
