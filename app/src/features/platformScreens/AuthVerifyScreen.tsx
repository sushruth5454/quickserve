import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Header, IconButton, InlineAlert, OTPInput, Screen, Text, useToast } from '../../components/ui';
import { BrandLogo } from '../../branding/BrandLogo';
import { useFeature } from '../../branding/FeatureFlagsProvider';
import { useBrandIdentity } from '../../branding/useBrandIdentity';
import { getMyProfile, getMyProvider, isDemoMode, sendOtp, verifyOtp } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { authErrorMessage, formatOtpCountdown } from '../../lib/authErrors';
import { goBackOr } from '../../lib/backNavigation';
import { haptics } from '../../lib/haptics';
import { reportError } from '../../lib/clientErrors/reporter';
import { formatPhone } from '../../lib/phone';
import { hasCompletedOnboarding, isSafeAuthReturnTo, resolveAuthDestination, returningUserRole } from '../../lib/returningUser';
import { useTheme } from '../../theme';

const RESEND_SECONDS = 60;

function useAuthVerifyController() {
  const t = useTheme();
  const toast = useToast();
  const { phone, inviteToken, returnTo } = useLocalSearchParams<{ phone: string; inviteToken?: string; returnTo?: string }>();
  const { setChoosingRole, setActiveRole } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(RESEND_SECONDS);
  const [otpVerified, setOtpVerified] = useState(false);
  const otpVerifiedRef = useRef(false);
  const busyRef = useRef(false);

  useEffect(() => {
    if (left <= 0 || otpVerified) return;
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [left, otpVerified]);

  const submit = async (value = code) => {
    let verified = otpVerifiedRef.current || otpVerified;
    if (!phone || (!verified && !/^\d{6}$/.test(value))) {
      setError('Enter the 6-digit code.');
      return;
    }
    if (busyRef.current) return;

    busyRef.current = true;
    let lookup: 'profile' | 'provider' | null = null;
    setBusy(true);
    setError(null);
    try {
      if (!verified) {
        setChoosingRole(true);
        await verifyOtp(phone, value);
        verified = true;
        otpVerifiedRef.current = true;
        setOtpVerified(true);
        haptics.success();
      }

      lookup = 'profile';
      const profile = await getMyProfile();
      lookup = null;
      if (profile && hasCompletedOnboarding(profile)) {
        let provider = null;
        if (profile.role_provider) {
          lookup = 'provider';
          provider = await getMyProvider();
          lookup = null;
        }
        const role = returningUserRole(profile, !!provider);
        const destination = resolveAuthDestination({
          inviteToken,
          returnTo,
          roleDefault: role === 'provider' ? '/dashboard' : '/',
        });
        const invited = typeof destination !== 'string';
        setActiveRole(invited ? 'customer' : role);
        setChoosingRole(false);
        if (invited) router.replace(destination);
        else setTimeout(() => router.replace(destination), 0);
        return;
      }

      const safePath = isSafeAuthReturnTo(returnTo) ? returnTo : undefined;
      const safeInvite = typeof inviteToken === 'string' && inviteToken.length > 0 && inviteToken === inviteToken.trim()
        ? inviteToken
        : undefined;
      router.replace(
        safeInvite || safePath
          ? {
              pathname: '/role',
              params: {
                ...(safeInvite ? { inviteToken: safeInvite } : {}),
                ...(safePath ? { returnTo: safePath } : {}),
              },
            }
          : '/role',
      );
    } catch (e) {
      if (!verified) {
        setChoosingRole(false);
        haptics.error();
        setError(authErrorMessage(e as Error));
        reportError(e, { source: 'manual' });
      } else {
        setError(
          lookup === 'provider'
            ? 'Unable to load your provider profile. Retry to continue.'
            : 'Unable to load your profile. Retry to continue.',
        );
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const resend = async () => {
    if (!phone || left > 0 || otpVerified) return;
    try {
      await sendOtp(phone);
      setLeft(RESEND_SECONDS);
      setCode('');
      toast({ message: 'New code sent', tone: 'success' });
    } catch (e) {
      setError(authErrorMessage(e as Error));
    }
  };

  return { t, phone, code, setCode, busy, error, setError, left, otpVerified, submit, resend };
}

/** One header for the code-entry step: back control, proportionate mark and tagline inside the brand band. */
function CxVerifyHeader({ tagline, testID }: { tagline: string | null; testID: string }) {
  const t = useTheme();
  const { useSafeAreaInsets } = require('react-native-safe-area-context') as typeof import('react-native-safe-area-context');
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient
      testID={testID}
      colors={[t.colors.heroFrom, t.colors.heroTo]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ paddingTop: insets.top, paddingBottom: t.spacing.lg }}
    >
      <View style={{ paddingHorizontal: t.spacing.xs, minHeight: 52, justifyContent: 'center', alignItems: 'flex-start' }}>
        <IconButton
          icon="chevron-back"
          color="onHero"
          accessibilityLabel="Go back"
          onPress={() => goBackOr(router, '/login' as Href)}
          size={24}
        />
      </View>
      <View style={{ paddingHorizontal: t.spacing.xxl, gap: t.spacing.xs }}>
        <BrandLogo
          context="auth"
          variant="full"
          colorScheme="dark"
          trimmed
          imageStyle={{ width: 112, height: 29 }}
          testID="oorva-brand-verify"
        />
        {tagline ? <Text variant="footnote" style={{ color: t.colors.onHero, opacity: 0.92 }}>{tagline}</Text> : null}
      </View>
    </LinearGradient>
  );
}
export default function AuthVerifyScreen() {
  const { t, phone, code, setCode, busy, error, setError, left, otpVerified, submit, resend } = useAuthVerifyController();
  const identity = useBrandIdentity('auth');
  const authUxFlag = useFeature('oorva_auth_ux');
  const authUx = identity.source === 'bundled' && authUxFlag;
  const cxAuth = useFeature('oorva_cx_auth') && identity.source === 'bundled';
  const ctaTitle = otpVerified ? 'Retry' : 'Verify & continue';
  const cta = (
    <Button
      title={ctaTitle}
      onPress={() => void submit()}
      loading={busy}
      disabled={busy || (!otpVerified && code.length !== 6)}
      size="lg"
      fullWidth
    />
  );

  return (
    <Screen
      header={cxAuth ? <CxVerifyHeader tagline={identity.tagline ?? null} testID={authUx ? 'o13c-auth-ux' : 'cx-auth-verify-header'} /> : <Header />}
      background={t.colors.surface}
      gutter={t.spacing.xxl}
      gap={t.spacing.xxl}
      footer={authUx ? undefined : cta}
    >
      {authUx && !cxAuth ? (
        <View testID="o13c-auth-ux" style={{ marginHorizontal: -t.spacing.xxl }}>
          <LinearGradient
            colors={[t.colors.heroFrom, t.colors.heroTo]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              height: 120,
              justifyContent: 'flex-end',
              paddingHorizontal: t.spacing.xxl,
              paddingBottom: t.spacing.lg,
              gap: t.spacing.xs,
            }}
          >
            <Text variant="overline" style={{ color: t.colors.onHero }}>{identity.displayName}</Text>
            {identity.tagline ? (
              <Text variant="footnote" style={{ color: t.colors.onHero, opacity: 0.92 }}>{identity.tagline}</Text>
            ) : null}
          </LinearGradient>
        </View>
      ) : null}
      <View style={{ gap: t.spacing.sm }}>
        <Text variant="title1" accessibilityRole="header">
          Verify your number
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 }}>
          <Text variant="body" color="muted">
            Enter the code sent to
          </Text>
          <Text variant="bodyStrong">{formatPhone(phone)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit phone number"
            onPress={() => goBackOr(router, '/login' as Href)}
            hitSlop={12}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <Text variant="calloutStrong" color="primaryText">
              Edit
            </Text>
          </Pressable>
        </View>
      </View>

      <OTPInput
        value={code}
        onChange={(v) => {
          setCode(v);
          if (error) setError(null);
        }}
        onComplete={(v) => void submit(v)}
        error={!!error}
        autoFocus
        accessibilityLabel="6-digit verification code"
      />

      <InlineAlert message={error} />

      {!otpVerified ? (
        <View style={{ alignItems: 'center', minHeight: 48, justifyContent: 'center' }}>
          {left > 0 ? (
            <Text variant="callout" color="muted">
              Resend code in{' '}
              <Text variant="calloutStrong" color="textSecondary" tabular>
                {formatOtpCountdown(left)}
              </Text>
            </Text>
          ) : (
            <Button title="Resend code" variant="ghost" onPress={() => void resend()} leftIcon="refresh" />
          )}
        </View>
      ) : null}

      {authUx ? cta : null}

      {isDemoMode ? <InlineAlert tone="warning" icon="flask-outline" message="Demo mode: the code is 123456." /> : null}
    </Screen>
  );
}
