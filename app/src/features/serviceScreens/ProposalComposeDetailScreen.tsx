import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Button, Card, Header, InlineAlert, Input, Screen, Section, Skeleton, Text, TextArea, useToast } from '../../components/ui';
import * as api from '../../lib/api';
import { formatINR, rupeesToPaise } from '../../lib/money';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { useFeatureControlHydrationReady, useFeatureControlState, type FeatureControlFreshness } from '../../branding/FeatureFlagsProvider';
import { getCataloguePackage, type CataloguePackage } from '../catalogue/api';
import { getCreatorProposalConfig, sendProposalWithDeadline, type CreatorProposalConfig } from '../proposals/api';
import {
  buildProposalSchedule,
  isProposalRevisionCount,
  MAX_SAFE_PROPOSAL_REVISIONS,
  MIN_SAFE_PROPOSAL_REVISIONS,
  packageProposalPrefill,
  parseDeliveryDate,
  proposalAmountError,
} from '../proposals/model';
import type { ProposalPackagePrefill } from '../proposals/model';
import type { ProposalRequest } from '../../lib/types';

export function isProposalComposeReady(input: {
  controlsHydrated: boolean;
  freshness: FeatureControlFreshness;
  proposalEnabled: boolean;
  requestResolved: boolean;
  configResolved: boolean;
}): boolean {
  return input.controlsHydrated
    && (input.freshness === 'cache' || input.freshness === 'live')
    && input.proposalEnabled
    && input.requestResolved
    && input.configResolved;
}

type ComposeField = 'title' | 'total' | 'advance' | 'revisions' | 'deliveryDate';
type ComposeFieldErrors = Record<ComposeField, string | undefined>;

const EMPTY_COMPOSE_FIELD_ERRORS: ComposeFieldErrors = {
  title: undefined,
  total: undefined,
  advance: undefined,
  revisions: undefined,
  deliveryDate: undefined,
};

function isValidCreatorProposalConfig(config: CreatorProposalConfig): boolean {
  return Number.isInteger(config.minRevisions)
    && config.minRevisions >= MIN_SAFE_PROPOSAL_REVISIONS
    && Number.isInteger(config.maxRevisions)
    && config.maxRevisions <= MAX_SAFE_PROPOSAL_REVISIONS
    && config.minRevisions <= config.maxRevisions
    && Number.isInteger(config.defaultRevisions)
    && config.defaultRevisions >= config.minRevisions
    && config.defaultRevisions <= config.maxRevisions
    && Number.isInteger(config.maxAdvanceBp) && config.maxAdvanceBp >= 0 && config.maxAdvanceBp <= 10000;
}

export default function ProposalComposeDetailScreen() {
  const { requestId } = useLocalSearchParams<{ requestId: string }>();
  const toast = useToast();
  const flags = useAppFeatureFlags();
  const featureState = useFeatureControlState();
  const controlsHydrated = useFeatureControlHydrationReady();
  const [title, setTitle] = useState('');
  const [total, setTotal] = useState('');
  const [advance, setAdvance] = useState('25');
  const [delivery, setDelivery] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [revisions, setRevisions] = useState('1');
  const [minRevisions, setMinRevisions] = useState(MIN_SAFE_PROPOSAL_REVISIONS);
  const [maxRevisions, setMaxRevisions] = useState(MAX_SAFE_PROPOSAL_REVISIONS);
  const [maxAdvanceBp, setMaxAdvanceBp] = useState(2500);
  const [configResolved, setConfigResolved] = useState(false);
  const [request, setRequest] = useState<ProposalRequest | null>(null);
  const [packageDetails, setPackageDetails] = useState<CataloguePackage | null>(null);
  const [packagePrefill, setPackagePrefill] = useState<ProposalPackagePrefill | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ComposeFieldErrors>(EMPTY_COMPOSE_FIELD_ERRORS);
  const proposalControlsReady = controlsHydrated && (featureState.freshness === 'cache' || featureState.freshness === 'live');
  const proposalParentReady = proposalControlsReady && flags.archetypes?.proposal === true;
  const deadlineEnabled = proposalParentReady && flags.isOn('creator_delivery_deadline');
  const canSend = isProposalComposeReady({
    controlsHydrated,
    freshness: featureState.freshness,
    proposalEnabled: flags.archetypes?.proposal === true,
    requestResolved: !!request && !error,
    configResolved,
  });

  useEffect(() => {
    let active = true;
    if (!requestId) return () => { active = false; };
    setRequest(null);
    setError(null);
    setPackageDetails(null);
    setPackagePrefill(null);
    setConfigResolved(false);
    setFieldErrors(EMPTY_COMPOSE_FIELD_ERRORS);
    void Promise.all([
      api.listProviderServiceRequests(),
      getCreatorProposalConfig(),
    ]).then(async ([requests, config]) => {
      if (!isValidCreatorProposalConfig(config)) throw new Error('Proposal settings are unavailable');
      const nextRequest = requests.find((row) => row.id === requestId) ?? null;
      if (!nextRequest) throw new Error('This proposal request is no longer available');
      let nextPackage: CataloguePackage | null = null;
      let nextPrefill: ProposalPackagePrefill | null = null;
      const packageId = typeof nextRequest.intake?.package_id === 'string'
        ? nextRequest.intake.package_id
        : null;
      if (packageId) {
        nextPackage = await getCataloguePackage(packageId);
        nextPrefill = packageProposalPrefill(nextPackage.package, nextRequest.event_start, config);
      }
      if (!active) return;
      setRequest(nextRequest);
      setConfigResolved(true);
      setPackageDetails(nextPackage);
      setPackagePrefill(nextPrefill);
      setMinRevisions(config.minRevisions);
      setMaxRevisions(config.maxRevisions);
      setMaxAdvanceBp(config.maxAdvanceBp);
      setAdvance(String(config.maxAdvanceBp / 100));
      setRevisions(String(nextPrefill?.revisions ?? config.defaultRevisions));
      if (nextPrefill) {
        setTitle(nextPrefill.title);
        setTotal(String(nextPrefill.totalPaise / 100));
        if (nextPrefill.deliveryDate) setDeliveryDate(nextPrefill.deliveryDate);
      }
      const requestedDate = nextRequest.intake?.deliver_by;
      if (!nextPrefill?.deliveryDate && typeof requestedDate === 'string') setDeliveryDate(requestedDate);
    }).catch((caught: Error) => {
      if (active) setError(caught.message);
    });
    return () => { active = false; };
  }, [requestId]);

  const send = async () => {
    if (!request || error || busy) return;
    if (!canSend) {
      setError('Proposal sending is currently unavailable');
      return;
    }
    setBusy(true); setError(null); setFieldErrors(EMPTY_COMPOSE_FIELD_ERRORS);
    try {
      if (!requestId) throw new Error('This proposal request is no longer available');
      const totalRupees = Number(total);
      const advancePercent = Number(advance);
      const revisionCount = Number(revisions);
      const amount = rupeesToPaise(totalRupees);
      const amountError = proposalAmountError(totalRupees, advancePercent, maxAdvanceBp);
      const nextFieldErrors: ComposeFieldErrors = { ...EMPTY_COMPOSE_FIELD_ERRORS };
      if (!title.trim()) nextFieldErrors.title = 'Add a line item title';
      if (!total.trim() || !Number.isFinite(totalRupees) || amount <= 0) {
        nextFieldErrors.total = 'Enter a positive fixed total';
      }
      if (!advance.trim() || !Number.isFinite(advancePercent) || advancePercent < 0 || advancePercent > 100) {
        nextFieldErrors.advance = 'Enter an advance between 0% and 100%';
      } else if (!nextFieldErrors.total && amountError) {
        nextFieldErrors.advance = amountError;
      }
      if (!revisions.trim() || !isProposalRevisionCount(revisionCount, minRevisions, maxRevisions)) {
        nextFieldErrors.revisions = `Revisions must be between ${minRevisions} and ${maxRevisions}`;
      }
      let deliveryDueAt: Date | null = null;
      if (deadlineEnabled) {
        deliveryDueAt = parseDeliveryDate(deliveryDate);
        if (!deliveryDueAt) {
          nextFieldErrors.deliveryDate = 'Add a valid deliver-by date';
        } else if (deliveryDueAt.getTime() <= Date.now()) {
          nextFieldErrors.deliveryDate = 'Deliver-by date must be in the future';
        } else {
          const eventStart = request?.event_start ? new Date(request.event_start) : null;
          if (eventStart && deliveryDueAt.getTime() > eventStart.getTime() + 365 * 24 * 60 * 60 * 1000) {
            nextFieldErrors.deliveryDate = 'Deliver-by date cannot be more than 365 days after the event';
          }
        }
      }
      if (Object.values(nextFieldErrors).some(Boolean)) {
        setFieldErrors(nextFieldErrors);
        return;
      }
      const deliverables = (packagePrefill?.deliverables ?? []).filter((item) => item.type !== 'revisions');
      if (delivery.trim()) deliverables.push({ type: 'final_delivery', qty: 1, spec: delivery.trim() });
      deliverables.push({ type: 'revisions', qty: revisionCount, spec: 'Revision rounds' });
      const schedule = buildProposalSchedule(amount, advancePercent, deliverables);
      if (schedule.length === 0 || schedule.some((row) => row.amount <= 0)
        || schedule.reduce((sum, row) => sum + row.amount, 0) !== amount) {
        throw new Error('The payment plan is unavailable');
      }
      await sendProposalWithDeadline({
        requestId,
        items: [{ seq: 1, kind: 'package', title: title.trim(), qty: 1, unit: 'job', unit_price: amount, bill_photo_url: null }],
        schedule,
        validUntil: new Date(Date.now() + 7 * 86400000),
        note,
        deliverables,
        deliveryDueAt,
      });
      toast({ message: 'Proposal sent', tone: 'success' });
      router.back();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      header={<Header title="Send proposal" />}
      footer={canSend
        ? <Button title="Send fixed proposal" size="lg" fullWidth loading={busy} disabled={busy} onPress={() => void send()} />
        : undefined}
    >
      {error ? <InlineAlert message={error} /> : !request ? <Skeleton height={220} /> : (
        <>
          {!proposalControlsReady
            ? <InlineAlert title="Proposal settings unavailable" message="Please try again when service settings are available. Existing request details remain available." />
            : !proposalParentReady
              ? <InlineAlert title="Proposal sending unavailable" message="New proposals are currently turned off. Existing request details remain available." />
              : null}
          <Section title="Customer brief">
            <Card>
              <Text>{String(request.intake?.brief ?? 'No free-text brief provided.')}</Text>
              {request.budget_max != null ? <Text color="textSecondary">Budget maximum: {formatINR(request.budget_max)}</Text> : null}
              <Text variant="caption" color="muted">
                {request.intake?.deliver_by
                  ? `Customer requested delivery by ${String(request.intake.deliver_by)}`
                  : `Event date: ${new Date(request.event_start).toLocaleDateString('en-IN')}`}
              </Text>
              {Object.entries(request.intake ?? {})
                .filter(([key]) => !['brief', 'package_id', 'deliver_by'].includes(key))
                .map(([key, value]) => <Text key={key} variant="footnote" color="textSecondary">{`${key.replaceAll('_', ' ')}: ${String(value)}`}</Text>)}
            </Card>
          </Section>
          {packageDetails ? (
            <Section title="Selected package">
              <Card>
                <Text variant="calloutStrong">{packageDetails.package.title}</Text>
                <Text color="textSecondary">{packageDetails.package.description}</Text>
                <Text variant="footnote" color="muted">Package terms are prefilled below; confirm the scope before sending.</Text>
              </Card>
            </Section>
          ) : null}
          <Section title="Scope">
            <Input
              label="Package / scope"
              value={title}
              onChangeText={(value) => {
                setTitle(value);
                setFieldErrors((current) => ({ ...current, title: undefined }));
              }}
              placeholder="Wedding photography · 8 hours"
              error={fieldErrors.title}
            />
            <Input
              label="Fixed total (₹)"
              keyboardType="number-pad"
              value={total}
              onChangeText={(value) => {
                setTotal(value);
                setFieldErrors((current) => ({ ...current, total: undefined }));
              }}
              error={fieldErrors.total}
            />
            <TextArea label="Terms" value={note} onChangeText={setNote} />
            {deadlineEnabled ? (
              <Input
                label="I will deliver by"
                placeholder="YYYY-MM-DD"
                value={deliveryDate}
                onChangeText={(value) => {
                  setDeliveryDate(value);
                  setFieldErrors((current) => ({ ...current, deliveryDate: undefined }));
                }}
                error={fieldErrors.deliveryDate}
              />
            ) : null}
            <Input
              label="Revisions included"
              keyboardType="number-pad"
              value={revisions}
              onChangeText={(value) => {
                setRevisions(value);
                setFieldErrors((current) => ({ ...current, revisions: undefined }));
              }}
              error={fieldErrors.revisions}
              helper={`Choose ${minRevisions} to ${maxRevisions} revision rounds. The agreed count is saved with the booking.`}
            />
          </Section>
          <Section title="Payment plan">
            <Input
              label="Advance (%)"
              keyboardType="number-pad"
              value={advance}
              onChangeText={(value) => {
                setAdvance(value);
                setFieldErrors((current) => ({ ...current, advance: undefined }));
              }}
              error={fieldErrors.advance}
            />
            <Card><Text color="textSecondary">Advance is capped at {maxAdvanceBp / 100}%. Remaining balance is due at completion or delivery. The platform fee is collected separately with the advance.</Text></Card>
          </Section>
          <Section title="Deliverables" subtitle="Optional">
            <TextArea label="What will be delivered?" value={delivery} onChangeText={setDelivery} placeholder="Edited gallery, album, turnaround…" />
          </Section>
        </>
      )}
    </Screen>
  );
}
