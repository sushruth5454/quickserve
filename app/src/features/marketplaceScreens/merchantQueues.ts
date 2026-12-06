import type { SupplierQuoteStatus, SupplierRfqSummary } from '../rfq/api';
import { rfqViewState } from '../rfq/rfqStateModel';
import type { EnquirySummary } from '../shops/api';

export interface MerchantQueueGroup<T> {
  key: string;
  title: string;
  items: T[];
}

export type EnquiryQueueKey = 'needs_reply' | 'waiting' | 'closed';
export type RfqQueueKey = 'quote_needed' | 'quoted' | 'closed';

const ENQUIRY_TITLES: Record<EnquiryQueueKey, string> = {
  needs_reply: 'Needs reply',
  waiting: 'Waiting',
  closed: 'Closed',
};

const RFQ_TITLES: Record<RfqQueueKey, string> = {
  quote_needed: 'Quote needed',
  quoted: 'Quoted',
  closed: 'Closed',
};

function time(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function enquiryQueueKey(enquiry: Pick<EnquirySummary, 'status' | 'shop_unread'>): EnquiryQueueKey {
  if (enquiry.status === 'closed') return 'closed';
  return (enquiry.shop_unread ?? 0) > 0 ? 'needs_reply' : 'waiting';
}

export function enquiryStatusLabel(status: EnquirySummary['status']): string {
  return status === 'closed' ? 'Closed' : 'Open';
}

export function groupMerchantEnquiries(enquiries: readonly EnquirySummary[]): MerchantQueueGroup<EnquirySummary>[] {
  const buckets: Record<EnquiryQueueKey, EnquirySummary[]> = { needs_reply: [], waiting: [], closed: [] };
  for (const enquiry of enquiries) buckets[enquiryQueueKey(enquiry)].push(enquiry);
  return (['needs_reply', 'waiting', 'closed'] as const)
    .map((key) => ({
      key,
      title: ENQUIRY_TITLES[key],
      items: [...buckets[key]].sort((a, b) => time(b.last_message_at) - time(a.last_message_at)),
    }))
    .filter((group) => group.items.length > 0);
}

export function rfqQueueKey(
  rfq: Pick<SupplierRfqSummary, 'rfq_status' | 'expires_at' | 'quote_status' | 'my_outcome'>,
  nowMs: number,
): RfqQueueKey {
  const outcome: SupplierQuoteStatus | null = rfq.my_outcome ?? rfq.quote_status;
  if (outcome === 'selected') return 'quoted';
  const view = rfqViewState({
    status: rfq.rfq_status,
    expiresAt: rfq.expires_at,
    quoteStatus: rfq.quote_status,
    myOutcome: rfq.my_outcome,
    canSendQuote: true,
    nowMs,
  });
  if (view.blockReason === 'closed' || view.blockReason === 'rfq_expired') return 'closed';
  if (outcome === 'sent') return 'quoted';
  if (outcome === 'rejected' || outcome === 'expired' || outcome === 'withdrawn') return 'closed';
  return 'quote_needed';
}

export function groupSupplierRfqs(rfqs: readonly SupplierRfqSummary[], nowMs: number): MerchantQueueGroup<SupplierRfqSummary>[] {
  const buckets: Record<RfqQueueKey, SupplierRfqSummary[]> = { quote_needed: [], quoted: [], closed: [] };
  for (const rfq of rfqs) buckets[rfqQueueKey(rfq, nowMs)].push(rfq);
  const sorters: Record<RfqQueueKey, (a: SupplierRfqSummary, b: SupplierRfqSummary) => number> = {
    quote_needed: (a, b) => time(a.expires_at) - time(b.expires_at),
    quoted: (a, b) => time(b.created_at) - time(a.created_at),
    closed: (a, b) => time(b.created_at) - time(a.created_at),
  };
  return (['quote_needed', 'quoted', 'closed'] as const)
    .map((key) => ({ key, title: RFQ_TITLES[key], items: [...buckets[key]].sort(sorters[key]) }))
    .filter((group) => group.items.length > 0);
}

export function merchantShopWorkCounts(
  enquiries: readonly EnquirySummary[] | null,
  rfqs: readonly SupplierRfqSummary[] | null,
  shopId: string,
  nowMs: number,
): { needsReply: number | null; quoteNeeded: number | null } {
  return {
    needsReply: enquiries === null
      ? null
      : enquiries.filter((item) => item.shop_id === shopId && enquiryQueueKey(item) === 'needs_reply').length,
    quoteNeeded: rfqs === null
      ? null
      : rfqs.filter((item) => item.shop_id === shopId && rfqQueueKey(item, nowMs) === 'quote_needed').length,
  };
}

export function workQueueSummary(count: number | null, singular: string, plural: string): string {
  if (count === null) return 'Open the queue';
  if (count === 0) return 'Nothing waiting';
  return `${count} ${count === 1 ? singular : plural}`;
}

export function shopEnquiriesSummary(count: number): string {
  if (count === 0) return 'Your shop conversations will appear here.';
  return `${count} ${count === 1 ? 'conversation' : 'conversations'} · View all`;
}

