import { router, useLocalSearchParams } from 'expo-router';
import { Fragment, useCallback, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Button, Card, ErrorState, FooterActions, Header, InlineAlert, Screen, Section, Skeleton, Text } from '../../components/ui';
import * as api from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatINR } from '../../lib/money';
import { useCreatorCx } from './creatorCx';
import { useSelectedLocation } from '../../lib/locationContext';
import { usePayment } from '../../lib/payments';
import type { Proposal, ProposalViewState } from '../../lib/types';
import { deliverableLabel, dueRuleLabel, proposalStatus } from '../../lib/proposalStatus';
import {
  acceptProposalWithFeePreview,
  getCreatorProposalConfig,
  getProposalFeePreview,
  getProposalViewState,
  proposalWithDeliveryDate,
  type ProposalFeePreview,
} from '../proposals/api';
import { RequestQuestionThread } from '../proposals/RequestQuestionThread';
import { proposalFeeChanged, proposalFeeLabel } from '../proposals/model';
import { useFocusedServiceRefresh } from '../serviceLifecycle/useFocusedServiceRefresh';

export type ProposalLayoutSection = 'state' | 'scope' | 'revisions' | 'work' | 'deliverables' | 'milestones' | 'money';

export function getProposalLayoutOrder(layoutEnabled: boolean): ProposalLayoutSection[] {
  return layoutEnabled
    ? ['state', 'scope', 'revisions', 'work', 'deliverables', 'milestones', 'money']
    : ['state', 'money', 'revisions', 'work', 'milestones', 'deliverables'];
}

export type ProposalFooterPlan = 'accept' | 'send-new' | 'none';

export function getProposalFooterPlan(
  layoutEnabled: boolean,
  state: { status?: string; canAccept?: boolean; canSendNew?: boolean } | null,
): ProposalFooterPlan {
  if (!state) return 'none';
  if (state.status === 'sent' && state.canAccept) return 'accept';
  return layoutEnabled && state.canSendNew ? 'send-new' : 'none';
}

function useWorkflowLayoutEnabled(): boolean {
  try {
    const { useAppFeatureFlags } = require('../../lib/featureFlags') as typeof import('../../lib/featureFlags');
    return useAppFeatureFlags().isOn('oorva_creators_ux');
  } catch {
    return false;
  }
}

export default function ProposalDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { userId } = useAuth();
  const workflowLayoutEnabled = useWorkflowLayoutEnabled();
  const cx = useCreatorCx();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [viewState, setViewState] = useState<ProposalViewState | null>(null);
  const [feePreview, setFeePreview] = useState<ProposalFeePreview | null>(null);
  const [feePreviewError, setFeePreviewError] = useState<string | null>(null);
  const [defaultRevisions, setDefaultRevisions] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const startPayment = usePayment();
  const { location } = useSelectedLocation();
  const providerView = viewState?.viewer_role === 'owner' || viewState?.viewer_role === 'manager';
  const status = proposal && viewState ? proposalStatus(proposal, viewState) : null;

  const load = useCallback(async (guard: { isCurrent: () => boolean }) => {
    if (!guard.isCurrent()) return;
    if (!id) {
      setError('This proposal is no longer available.');
      return;
    }

    setError(null);
    try {
      const [nextProposal, nextView] = await Promise.all([api.getProposal(id), getProposalViewState(id)]);
      if (!guard.isCurrent()) return;

      setProposal(nextProposal);
      setViewState(nextView);
      const providerRole = nextView.viewer_role === 'owner' || nextView.viewer_role === 'manager';
      const feeRequest = nextView.can_accept ? getProposalFeePreview(id) : Promise.resolve(null);
      const configRequest = providerRole ? getCreatorProposalConfig() : Promise.resolve(null);
      const [feeResult, configResult] = await Promise.allSettled([feeRequest, configRequest]);
      if (!guard.isCurrent()) return;

      if (feeResult.status === 'fulfilled') {
        setFeePreview(feeResult.value);
        setFeePreviewError(null);
      } else {
        setFeePreview(null);
        setFeePreviewError((feeResult.reason as Error).message);
      }
      if (configResult.status === 'fulfilled' && configResult.value) {
        setDefaultRevisions(configResult.value.defaultRevisions);
      } else if (!providerRole) {
        setDefaultRevisions(1);
      }
      setError(null);
      setAcceptError(null);
    } catch (caught) {
      if (guard.isCurrent()) setError((caught as Error).message);
    }
  }, [id]);

  const { refresh } = useFocusedServiceRefresh(load, {
    contextKey: `proposal:${userId ?? 'anonymous'}:${id ?? ''}`,
    enabled: true,
    intervalMs: id ? 30_000 : null,
  });

  const accept = async () => {
    if (!proposal || !viewState?.can_accept) return;
    if (!feePreview) {
      setFeePreviewError('Refresh the proposal to load its platform fee before accepting.');
      return;
    }
    setBusy(true);
    setAcceptError(null);
    try {
      const latestFeePreview = await getProposalFeePreview(proposal.id);
      if (proposalFeeChanged(feePreview, latestFeePreview)) {
        setFeePreview(latestFeePreview);
        setAcceptError('The amount due today changed. Review the updated fee and tap Accept again to continue.');
        return;
      }
      const bookingId = await acceptProposalWithFeePreview(proposal.id, location.addressId ?? null, latestFeePreview);
      await startPayment(bookingId);
      router.replace({ pathname: '/booking/[id]', params: { id: bookingId } });
    } catch (caught) {
      const message = (caught as Error).message;
      if (/fee preview changed/i.test(message)) {
        try {
          setFeePreview(await getProposalFeePreview(proposal.id));
          setAcceptError('The amount due today changed. Review the updated fee and tap Accept again to continue.');
          return;
        } catch {
          setFeePreview(null);
          setFeePreviewError('Refresh the proposal to load its current platform fee.');
          return;
        }
      }
      setAcceptError(/address is required/i.test(message)
        ? 'Choose a saved address for the venue (tap your location at the top of Home), then accept again.'
        : message);
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    if (!proposal || !viewState?.can_withdraw || busy) return;
    setBusy(true);
    setAcceptError(null);
    try {
      await api.withdrawProposal(proposal.id);
      await refresh();
    } catch (caught) {
      setAcceptError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const proposalTerms = proposal ? proposalWithDeliveryDate(proposal) : null;
  const deliverables = (proposal?.deliverables ?? []) as Array<{ type?: string; spec?: string; qty?: number }>;
  const revisionsTerm = deliverables.find((item) => item.type === 'revisions');
  const visibleDeliverables = deliverables.filter((item) => item.type !== 'revisions');
  const currentBookingId = viewState?.current_booking_id;
  const footerPlan = getProposalFooterPlan(workflowLayoutEnabled, proposal && viewState
    ? { status: proposal.status, canAccept: viewState.can_accept, canSendNew: viewState.can_send_new }
    : null);
  const layoutSections: Record<ProposalLayoutSection, ReactNode> | null = proposal && viewState ? {
    state: (
      <>
        {error ? <InlineAlert title="Proposal could not be refreshed" message={error} /> : null}
        {acceptError ? <InlineAlert title="Could not continue yet" message={acceptError} /> : null}
        {feePreviewError && viewState?.can_accept
          ? <InlineAlert title="Fee preview unavailable" message={feePreviewError} />
          : null}
        {providerView && proposal.status === 'accepted' ? (
          <InlineAlert
            title={status?.label}
            message={status?.label.includes('pending')
              ? 'The customer approved your quote. The booking becomes confirmed only after the advance and platform fee are paid.'
              : undefined}
          />
        ) : null}
        {viewState.viewer_role === 'customer' && viewState.can_accept && (!workflowLayoutEnabled || !currentBookingId) ? (
          <InlineAlert title="30-minute payment hold" message="Accepting reserves the provider for 30 minutes. Pay the advance and platform fee in that window to confirm." />
        ) : null}
        {currentBookingId && viewState.viewer_role !== 'admin' ? (
          <Card>
            <Text variant="bodyStrong">
              {workflowLayoutEnabled
                ? `Booking status: ${viewState.current_booking_status?.replaceAll('_', ' ') ?? 'Unavailable'}`
                : status?.label}
            </Text>
            {viewState.can_accept && workflowLayoutEnabled ? null : (
              <Button
                title="View current booking"
                variant="outline"
                onPress={() => router.push({ pathname: '/booking/[id]', params: { id: currentBookingId } })}
              />
            )}
          </Card>
        ) : null}
      </>
    ),
    scope: workflowLayoutEnabled ? (
      <Card>
        <Text variant="caption" color="muted">{proposal.providers?.profiles?.full_name ?? 'Verified provider'}</Text>
        <Text variant="caption" color="muted">Scope and terms</Text>
        {proposal.note ? <Text color="textSecondary">{proposal.note}</Text> : <Text color="muted">No additional terms were added.</Text>}
        {proposalTerms?.delivery_due_at ? (
          <Text variant="footnoteStrong">Delivery by {new Date(proposalTerms.delivery_due_at).toLocaleDateString('en-IN')}</Text>
        ) : null}
      </Card>
    ) : null,
    revisions: revisionsTerm || proposal.status === 'sent' ? (
      <Card>
        <Text variant="bodyStrong">Revisions included: {revisionsTerm?.qty ?? defaultRevisions}</Text>
      </Card>
    ) : null,
    work: (
      <Section title="Included work">
        {proposal.proposal_items.map((item) => (
          <Card key={`${proposal.id}-${item.seq}`}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
              <View style={{ flex: 1 }}><Text variant="calloutStrong">{item.title}</Text><Text variant="caption" color="muted">{item.qty} {item.unit ?? ''}</Text></View>
              <Text variant="calloutStrong" tabular>{formatINR(Math.round(item.qty * item.unit_price))}</Text>
            </View>
          </Card>
        ))}
      </Section>
    ),
    deliverables: (
      <Section title="Deliverables">
        {visibleDeliverables.length ? visibleDeliverables.map((item, index) =>
          <Text key={index}>• {deliverableLabel(item.type ?? 'delivery')}{item.spec ? ` — ${item.spec}` : ''}</Text>)
          : <Text color="muted">No separate post-service deliverables.</Text>}
      </Section>
    ),
    milestones: (
      <Section title="Payment milestones">
        {proposal.proposal_schedule.map((row) => (
          <Card key={row.id}>
            <Text variant="bodyStrong">{row.label}</Text>
            <Text>{formatINR(row.amount)}</Text>
            <Text variant="caption" color="muted">{dueRuleLabel(row.due_rule)}</Text>
          </Card>
        ))}
      </Section>
    ),
    money: workflowLayoutEnabled ? (
      <Card>
        <Text variant="caption" color="muted">Service total</Text>
        <Text variant="title2">{formatINR(proposal.total)}</Text>
        {feePreview && proposal.status === 'sent' && viewState.can_accept ? (
          <Text variant="footnoteStrong">Platform fee {formatINR(feePreview.platform_fee)}</Text>
        ) : null}
      </Card>
    ) : (
      <Card>
        <Text variant="caption" color="muted">Service total</Text>
        <Text variant="title2">{formatINR(proposal.total)}</Text>
        {proposal.note ? <Text color="textSecondary">{proposal.note}</Text> : null}
        {proposalTerms?.delivery_due_at ? (
          <Text variant="footnoteStrong">Delivery by {new Date(proposalTerms.delivery_due_at).toLocaleDateString('en-IN')}</Text>
        ) : null}
        {feePreview && proposal.status === 'sent' && viewState.can_accept ? (
          <Text variant="footnoteStrong">{proposalFeeLabel(feePreview)}</Text>
        ) : null}
      </Card>
    ),
  } : null;

  return (
    <Screen
      header={<Header title={providerView ? 'Your proposal' : 'Proposal'} subtitle={status?.label ?? proposal?.providers?.profiles?.full_name ?? undefined} />}
      footer={footerPlan === 'accept'
        ? (workflowLayoutEnabled
          ? <>
              {cx && proposal && feePreview ? (
                <Card>
                  <Text variant="caption" color="muted">Service total {formatINR(proposal.total)}</Text>
                  <Text variant="footnoteStrong">Platform fee {formatINR(feePreview.platform_fee)}</Text>
                  <Text variant="bodyStrong">Total today {formatINR(feePreview.total_today)}</Text>
                </Card>
              ) : null}
              <FooterActions
                primary={{
                  title: feePreview ? `Accept & reserve · Total today ${formatINR(feePreview.total_today)}` : 'Accept & reserve',
                  onPress: () => void accept(),
                  loading: busy,
                  disabled: !feePreview,
                }}
              />
            </>
          : <Button
              title={feePreview ? `Accept & reserve · Total today ${formatINR(feePreview.total_today)}` : 'Accept & reserve'}
              fullWidth
              size="lg"
              loading={busy}
              disabled={!feePreview}
              onPress={() => void accept()}
            />)
        : footerPlan === 'send-new' && proposal
          ? <FooterActions
              primary={{
                title: 'Send a new proposal',
                onPress: () => router.push({ pathname: '/proposal/compose/[requestId]', params: { requestId: proposal.request_id } }),
              }}
            />
          : undefined}
    >
      {!proposal || !viewState ? (
        error ? <ErrorState message={error} onRetry={() => void refresh()} /> : <Skeleton height={260} />
      ) : (
        <>
          {layoutSections
            ? getProposalLayoutOrder(workflowLayoutEnabled).map((section) => (
                <Fragment key={section}>{layoutSections[section]}</Fragment>
              ))
            : null}
          {viewState.can_withdraw ? <Button title="Withdraw proposal" variant="destructiveGhost" loading={busy} onPress={() => void withdraw()} /> : null}
          {viewState.can_send_new && footerPlan !== 'send-new' ? (
            <Button title="Send a new proposal" onPress={() => router.push({ pathname: '/proposal/compose/[requestId]', params: { requestId: proposal.request_id } })} />
          ) : null}
          {viewState.can_message ? (
            <Section title="Questions">
              <RequestQuestionThread
                requestId={proposal.request_id}
                providerId={proposal.provider_id}
                otherPartyLabel={viewState.viewer_role === 'customer' ? 'Creator' : 'Customer'}
              />
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}
