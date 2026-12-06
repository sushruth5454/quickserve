import { router, useLocalSearchParams } from 'expo-router';
import { Fragment, useCallback, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Button, Card, EmptyState, ErrorState, Header, InlineAlert, Screen, Section, Skeleton, Text, useConfirm, useToast } from '../../components/ui';
import { Badge } from '../../components/ui/Badge';
import { getLowestQuoteId } from '../../components/market/compareModel';
import * as api from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatINR } from '../../lib/money';
import { useT } from '../../i18n';
import { useCreatorCx } from './creatorCx';
import type { Proposal, ProposalViewState, ServiceRequest } from '../../lib/types';
import { QuoteCompareTable } from '../../components/market/QuoteCompareTable';
import { buildProposalComparison } from '../proposals/comparePresentation';
import { getProposalViewState, isActiveProposalBookingStatus } from '../proposals/api';
import { proposalStatus } from '../../lib/proposalStatus';
import { useFocusedServiceRefresh } from '../serviceLifecycle/useFocusedServiceRefresh';

export type RequestDetailSection = 'context' | 'brief' | 'currentBooking' | 'comparison' | 'cancel';

export function getRequestDetailLayoutOrder(layoutEnabled: boolean): RequestDetailSection[] {
  return layoutEnabled
    ? ['context', 'brief', 'currentBooking', 'comparison', 'cancel']
    : ['context', 'currentBooking', 'comparison', 'cancel'];
}

function isPrivateIntakeKey(key: string): boolean {
  return /(address|location|latitude|longitude|coordinates?|phone|email|contact|(^|_)lat($|_)|(^|_)lng($|_))/i.test(key);
}

function formatVisibleIntakeValue(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return value.map(formatVisibleIntakeValue).filter((item): item is string => item !== null).join(', ') || null;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !isPrivateIntakeKey(key))
      .map(([key, nested]) => {
        const formatted = formatVisibleIntakeValue(nested);
        return formatted ? `${key.replaceAll('_', ' ')}: ${formatted}` : null;
      })
      .filter((item): item is string => item !== null);
    return entries.length ? entries.join('; ') : null;
  }
  return null;
}

export function requestBriefPresentation(intake: Record<string, unknown> | null | undefined) {
  const values = intake ?? {};
  const answers = Object.entries(values)
    .filter(([key]) => !['brief', 'package_id', 'deliver_by'].includes(key) && !isPrivateIntakeKey(key))
    .map(([key, value]) => {
      const formatted = formatVisibleIntakeValue(value);
      return formatted ? { label: key.replaceAll('_', ' '), value: formatted } : null;
    })
    .filter((item): item is { label: string; value: string } => item !== null);
  return {
    brief: typeof values.brief === 'string' ? values.brief : 'No free-text brief provided.',
    answers,
  };
}

function useWorkflowLayoutEnabled(): boolean {
  try {
    const { useAppFeatureFlags } = require('../../lib/featureFlags') as typeof import('../../lib/featureFlags');
    return useAppFeatureFlags().isOn('oorva_creators_ux');
  } catch {
    return false;
  }
}

export default function RequestDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { userId } = useAuth();
  const workflowLayoutEnabled = useWorkflowLayoutEnabled();
  const cx = useCreatorCx();
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [proposalViews, setProposalViews] = useState<Record<string, ProposalViewState>>({});
  const [expandedHistoryProposalId, setExpandedHistoryProposalId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [requestLocationMode, setRequestLocationMode] = useState<'remote' | 'event' | 'unknown'>('unknown');
  const confirm = useConfirm();
  const toast = useToast();
  const t = useT();

  const load = useCallback(async (guard: { isCurrent: () => boolean }) => {
    if (!guard.isCurrent()) return;
    if (!id) {
      setUnavailable(true);
      setError(null);
      setLoading(false);
      return;
    }
    setRequestLocationMode('unknown');
    setLoading(true);
    try {
      const nextRequest = await api.getServiceRequest(id);
      if (!guard.isCurrent()) return;
      if (!nextRequest) {
        setRequest(null);
        setProposals([]);
        setProposalViews({});
        setUnavailable(true);
        setError(null);
        return;
      }
      const requestCategory = workflowLayoutEnabled
        ? await import('../catalogue/api')
          .then(({ getCatalogueCategoryById }) => getCatalogueCategoryById(nextRequest.category_id, nextRequest.city))
          .catch(() => null)
        : null;
      if (!guard.isCurrent()) return;
      const nextProposals = await api.listRequestProposals(id);
      if (!guard.isCurrent()) return;
      const viewEntries = await Promise.all(nextProposals.map(async (proposal) => [
        proposal.id,
        await getProposalViewState(proposal.id),
      ] as const));
      if (!guard.isCurrent()) return;
      setRequest(nextRequest);
      setRequestLocationMode(requestCategory
        ? requestCategory.location_modes?.length === 1 && requestCategory.location_modes[0] === 'remote'
          ? 'remote'
          : 'event'
        : 'unknown');
      setProposals(nextProposals);
      setProposalViews(Object.fromEntries(viewEntries));
      setUnavailable(false);
      setError(null);
    } catch (caught) {
      if (guard.isCurrent()) setError((caught as Error).message);
    } finally {
      if (guard.isCurrent()) setLoading(false);
    }
  }, [id, workflowLayoutEnabled]);

  const { refresh, refreshing } = useFocusedServiceRefresh(load, {
    contextKey: `request:${userId ?? 'anonymous'}:${id ?? ''}`,
    enabled: true,
    intervalMs: id ? 30_000 : null,
  });

  const hasClosedActiveBooking = request?.status === 'closed'
    && Object.values(proposalViews).some((state) =>
      state.viewer_role === 'customer'
      && Boolean(state.current_booking_id)
      && isActiveProposalBookingStatus(state.current_booking_status),
    );
  const comparison = request
    ? buildProposalComparison(proposals, proposalViews, request)
    : null;
  const lowestCxQuoteId = comparison
    ? getLowestQuoteId(comparison.rows, (proposalId) => comparison.excludedFromLowestIds.has(proposalId))
    : null;
  const briefPresentation = request ? requestBriefPresentation(request.intake) : null;

  const cancelRequest = async () => {
    if (!request || !['open', 'closed'].includes(request.status)) return;
    const confirmed = await confirm({
      title: 'Cancel this request?',
      message: 'Providers will no longer be able to send proposals for this brief.',
      confirmLabel: 'Cancel request',
      cancelLabel: 'Keep request',
      destructive: true,
    });
    if (!confirmed) return;
    setActionError(null);
    try {
      await api.cancelServiceRequest(request.id);
      toast({ message: 'Request cancelled', tone: 'success' });
      await refresh();
    } catch (caught) {
      setActionError((caught as Error).message);
    }
  };

  const openProposal = (proposalId: string) => {
    if (!request) return;
    router.push({ pathname: '/proposal/[id]', params: { id: proposalId, requestId: request.id } });
  };

  const requestSections: Record<RequestDetailSection, ReactNode> | null = request ? {
    context: workflowLayoutEnabled ? (
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text variant="calloutStrong">{request.status === 'open' ? 'Proposals arriving' : request.status}</Text>
          <Text variant="caption" color="muted">Expires {new Date(request.expires_at).toLocaleDateString('en-IN')}</Text>
        </View>
        <Text color="textSecondary">{request.area || request.city}</Text>
        {requestLocationMode === 'remote' ? (
          <Text variant="footnoteStrong">
            Remote delivery deadline: {new Date(typeof request.intake?.deliver_by === 'string' ? request.intake.deliver_by : request.event_start).toLocaleDateString('en-IN')}
          </Text>
        ) : requestLocationMode === 'event' ? (
          <>
            <Text variant="footnoteStrong">Event date: {new Date(request.event_start).toLocaleDateString('en-IN')}</Text>
            {typeof request.intake?.deliver_by === 'string'
              && request.intake.deliver_by !== request.event_start.slice(0, 10)
              ? <Text variant="footnoteStrong">Requested delivery by {new Date(request.intake.deliver_by).toLocaleDateString('en-IN')}</Text>
              : null}
          </>
        ) : (
          <>
            <Text variant="footnoteStrong">Scheduled date: {new Date(request.event_start).toLocaleDateString('en-IN')}</Text>
            {typeof request.intake?.deliver_by === 'string'
              && request.intake.deliver_by !== request.event_start.slice(0, 10)
              ? <Text variant="footnoteStrong">Requested delivery by {new Date(request.intake.deliver_by).toLocaleDateString('en-IN')}</Text>
              : null}
          </>
        )}
        {request.budget_max != null ? <Text variant="footnoteStrong">Maximum budget: {formatINR(request.budget_max)}</Text> : null}
        <Text variant="footnote" color="muted">Your address and contact details stay hidden until the advance is paid.</Text>
      </Card>
    ) : (
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text variant="calloutStrong">{request.status === 'open' ? 'Proposals arriving' : request.status}</Text>
          <Text variant="caption" color="muted">Expires {new Date(request.expires_at).toLocaleDateString('en-IN')}</Text>
        </View>
        <Text color="textSecondary">{request.area || request.city}</Text>
        {typeof request.intake?.deliver_by === 'string'
          ? <Text variant="footnoteStrong">Deliver by {new Date(request.intake.deliver_by).toLocaleDateString('en-IN')}</Text>
          : null}
        <Text variant="footnote" color="muted">Your address and contact details stay hidden until the advance is paid.</Text>
      </Card>
    ),
    brief: workflowLayoutEnabled ? (
      <Section title="Customer brief">
        <Card>
          <Text>{briefPresentation?.brief}</Text>
          {briefPresentation?.answers.map((answer) => (
            <Text key={answer.label} variant="footnote" color="textSecondary">{`${answer.label}: ${answer.value}`}</Text>
          ))}
        </Card>
      </Section>
    ) : null,
    currentBooking: comparison?.currentBooking?.state.viewer_role === 'customer' ? (
      <Section title="Current booking">
        <Card>
          <Text variant="bodyStrong">This request already has a booking.</Text>
          <Text color="muted">
            Status: {comparison.currentBooking.state.current_booking_status?.replaceAll('_', ' ') ?? 'Unavailable'}
          </Text>
          <Button
            title={request.status === 'closed'
              && isActiveProposalBookingStatus(comparison.currentBooking.state.current_booking_status)
              ? 'Continue/Manage booking'
              : 'View current booking'}
            variant="outline"
            onPress={() => router.push({
              pathname: '/booking/[id]',
              params: { id: comparison.currentBooking?.bookingId ?? '' },
            })}
          />
        </Card>
      </Section>
    ) : null,
    comparison: (
      <Section title="Proposals" subtitle="Compare fixed totals, milestones and delivery terms.">
        {proposals.length === 0 ? (
          <EmptyState icon="document-text-outline" title="Waiting for proposals" message="Verified providers will reply here. You can ask each provider questions in their proposal thread." />
        ) : (
          <>
            {comparison ? (
              <>
                {cx ? (
                  <>
                    {comparison.rows.map((row) => (
                      <Card key={row.id}>
                        <Text variant="bodyStrong">{row.who}</Text>
                        {row.id === lowestCxQuoteId ? <Badge tone="success" label={t('compare.lowest')} /> : null}
                        <Text variant="title2" tabular>{formatINR(row.pricePaise)}</Text>
                        {row.detail1 ? <Text variant="footnote" color="muted">Payments: {row.detail1}</Text> : null}
                        {row.detail2 ? <Text variant="footnote" color="muted">Valid until: {row.detail2}</Text> : null}
                        {(comparison.warnings[row.id] ?? []).map((warning) => (
                          <InlineAlert key={warning} tone="warning" message={warning} />
                        ))}
                        {comparison.selectableIds.has(row.id) ? (
                          <Button title="View / ask provider" variant="outline" onPress={() => openProposal(row.id)} />
                        ) : null}
                      </Card>
                    ))}
                  </>
                ) : (
                  <QuoteCompareTable
                    rows={comparison.rows}
                    detailHeaders={['Payment milestones', 'Valid until']}
                    selectLabel="View / ask provider"
                    onSelect={openProposal}
                    selectable={(proposalId) => comparison.selectableIds.has(proposalId)}
                    excludeFromLowest={(proposalId) => comparison.excludedFromLowestIds.has(proposalId)}
                    warnings={comparison.warnings}
                  />
                )}
                {comparison.history.length > 0 ? (
                  <Section title="Earlier proposal versions" subtitle="Read-only proposal history.">
                    {comparison.history.map((proposal) => {
                      const state = proposalViews[proposal.id];
                      const expanded = expandedHistoryProposalId === proposal.id;
                      const deliverables = proposal.deliverables as Array<{ type?: string; spec?: string; qty?: number }>;
                      return (
                        <Card key={proposal.id}>
                          <Text variant="bodyStrong">{proposal.providers?.profiles?.full_name ?? 'Verified provider'}</Text>
                          <Text color="muted">
                            Version {proposal.version} · {proposalStatus(proposal, state ?? null).label}
                          </Text>
                          <Text variant="calloutStrong">{formatINR(proposal.total)}</Text>
                          <Button
                            title={expanded ? 'Hide version details' : 'View version details'}
                            variant="outline"
                            onPress={() => setExpandedHistoryProposalId(expanded ? null : proposal.id)}
                          />
                          {expanded ? (
                            <View style={{ gap: 8 }}>
                              <Text variant="footnote" color="muted">
                                Valid until {new Date(proposal.valid_until).toLocaleDateString('en-IN')}
                              </Text>
                              {proposal.note ? <Text color="textSecondary">{proposal.note}</Text> : null}
                              {proposal.proposal_items.map((item) => (
                                <Text key={`${proposal.id}-item-${item.seq}`} variant="footnote">
                                  {item.title} · {item.qty} {item.unit ?? ''} · {formatINR(Math.round(item.qty * item.unit_price))}
                                </Text>
                              ))}
                              {proposal.proposal_schedule.map((payment) => (
                                <Text key={`${proposal.id}-payment-${payment.seq}`} variant="footnote">
                                  {payment.label} · {formatINR(payment.amount)} · {payment.due_rule.replaceAll('_', ' ')}
                                </Text>
                              ))}
                              {deliverables.map((item, index) => (
                                <Text key={`${proposal.id}-deliverable-${index}`} variant="footnote">
                                  {item.type?.replaceAll('_', ' ') ?? 'Delivery'}{item.spec ? ` · ${item.spec}` : ''}
                                  {item.qty == null ? '' : ` · ${item.qty}`}
                                </Text>
                              ))}
                            </View>
                          ) : null}
                        </Card>
                      );
                    })}
                  </Section>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </Section>
    ),
    cancel: ['open', 'closed'].includes(request.status) && !hasClosedActiveBooking
      ? <Button title="Cancel request" variant="destructive" onPress={() => void cancelRequest()} />
      : null,
  } : null;

  return (
    <Screen
      header={<Header
        title={request?.categories?.name ?? 'Your request'}
        subtitle={!workflowLayoutEnabled && request
          ? new Date(request.event_start).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })
          : undefined}
      />}
      refreshing={loading || refreshing}
      onRefresh={() => void refresh()}
    >
      {unavailable ? (
        <EmptyState title="Request unavailable" message="This request may have been removed or you may no longer have access." />
      ) : error && !request ? (
        <ErrorState message={error} onRetry={() => void refresh()} />
      ) : !request ? (
        <Skeleton height={180} />
      ) : (
        <>
          {error ? <InlineAlert title="Request could not be refreshed" message={error} /> : null}
          {actionError ? <InlineAlert message={actionError} /> : null}
          {requestSections
            ? getRequestDetailLayoutOrder(workflowLayoutEnabled).map((section) => (
                <Fragment key={section}>{requestSections[section]}</Fragment>
              ))
            : null}
        </>
      )}
    </Screen>
  );
}
