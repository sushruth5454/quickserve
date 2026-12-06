import type { SupplierRfqSummary } from '../../rfq/api';
import type { EnquirySummary } from '../../shops/api';

jest.doMock('../../../lib/featureFlags', () => ({ useAppFeatureFlags: () => ({ isOn: () => false }) }));

const { isMerchantCxOn } = require('../merchantCx') as typeof import('../merchantCx');
const {
  enquiryQueueKey,
  enquiryStatusLabel,
  groupMerchantEnquiries,
  groupSupplierRfqs,
  merchantShopWorkCounts,
  rfqQueueKey,
  shopEnquiriesSummary,
  workQueueSummary,
} = require('../merchantQueues') as typeof import('../merchantQueues');

const NOW = Date.parse('2030-04-10T00:00:00.000Z');

function enquiry(overrides: Partial<EnquirySummary>): EnquirySummary {
  return {
    id: 'e',
    shop_id: 'shop-1',
    product_id: null,
    shop_name: 'Shop',
    product_name: null,
    status: 'open',
    last_message_at: '2030-04-01T00:00:00.000Z',
    ...overrides,
  };
}

function rfq(overrides: Partial<SupplierRfqSummary>): SupplierRfqSummary {
  return {
    shop_id: 'shop-1',
    shop_name: 'Shop',
    rfq_id: 'r',
    title: 'RFQ',
    category_name: 'Tools',
    city: 'City',
    area: 'Area',
    needs_delivery: false,
    needed_by: '2030-04-20',
    expires_at: '2030-04-15T00:00:00.000Z',
    created_at: '2030-04-01T00:00:00.000Z',
    item_count: 1,
    quote_status: null,
    rfq_status: 'open',
    my_outcome: null,
    business_role: 'manager',
    ...overrides,
  };
}

describe('CX8 switch gate (E-01..E-08)', () => {
  it('is ON only when both oorva_brand and oorva_cx_merchant are ON', () => {
    const flags = (on: string[]) => (key: string) => on.includes(key);
    expect(isMerchantCxOn(flags(['oorva_brand', 'oorva_cx_merchant']))).toBe(true);
    expect(isMerchantCxOn(flags(['oorva_cx_merchant']))).toBe(false);
    expect(isMerchantCxOn(flags(['oorva_brand']))).toBe(false);
    expect(isMerchantCxOn(flags([]))).toBe(false);
  });
});

describe('E-03 merchant enquiry queue', () => {
  it('groups unread open enquiries as Needs reply, read open as Waiting, closed as Closed', () => {
    expect(enquiryQueueKey({ status: 'open', shop_unread: 2 })).toBe('needs_reply');
    expect(enquiryQueueKey({ status: 'open', shop_unread: 0 })).toBe('waiting');
    expect(enquiryQueueKey({ status: 'open', shop_unread: undefined })).toBe('waiting');
    expect(enquiryQueueKey({ status: 'closed', shop_unread: 5 })).toBe('closed');
  });

  it('orders groups Needs reply, Waiting, Closed, newest first, and omits empty groups', () => {
    const groups = groupMerchantEnquiries([
      enquiry({ id: 'closed', status: 'closed' }),
      enquiry({ id: 'waiting-old', last_message_at: '2030-04-01T00:00:00.000Z' }),
      enquiry({ id: 'waiting-new', last_message_at: '2030-04-05T00:00:00.000Z' }),
      enquiry({ id: 'needs', shop_unread: 1 }),
    ]);
    expect(groups.map((group) => group.title)).toEqual(['Needs reply', 'Waiting', 'Closed']);
    expect(groups[1]?.items.map((item) => item.id)).toEqual(['waiting-new', 'waiting-old']);
    expect(groupMerchantEnquiries([enquiry({ id: 'only', status: 'closed' })]).map((group) => group.title)).toEqual(['Closed']);
    expect(groupMerchantEnquiries([])).toEqual([]);
  });

  it('prints a human status label instead of the raw status value', () => {
    expect(enquiryStatusLabel('open')).toBe('Open');
    expect(enquiryStatusLabel('closed')).toBe('Closed');
  });
});

describe('E-04 supplier RFQ queue', () => {
  it('maps quote state to Quote needed, Quoted and Closed', () => {
    expect(rfqQueueKey(rfq({}), NOW)).toBe('quote_needed');
    expect(rfqQueueKey(rfq({ quote_status: 'sent' }), NOW)).toBe('quoted');
    expect(rfqQueueKey(rfq({ quote_status: 'selected' }), NOW)).toBe('quoted');
    expect(rfqQueueKey(rfq({ quote_status: 'sent', my_outcome: 'rejected' }), NOW)).toBe('closed');
    expect(rfqQueueKey(rfq({ rfq_status: 'closed' }), NOW)).toBe('closed');
    expect(rfqQueueKey(rfq({ expires_at: '2030-04-09T00:00:00.000Z' }), NOW)).toBe('closed');
  });

  it('keeps a selected quote under Quoted even after the RFQ is closed', () => {
    expect(rfqQueueKey(rfq({ my_outcome: 'selected', rfq_status: 'closed' }), NOW)).toBe('quoted');
  });

  it('sorts Quote needed by nearest deadline and omits empty groups', () => {
    const groups = groupSupplierRfqs([
      rfq({ rfq_id: 'late', expires_at: '2030-04-20T00:00:00.000Z' }),
      rfq({ rfq_id: 'soon', expires_at: '2030-04-11T00:00:00.000Z' }),
      rfq({ rfq_id: 'sent', quote_status: 'sent' }),
    ], NOW);
    expect(groups.map((group) => group.title)).toEqual(['Quote needed', 'Quoted']);
    expect(groups[0]?.items.map((item) => item.rfq_id)).toEqual(['soon', 'late']);
  });
});

describe('E-05 shop work queue counts', () => {
  it('counts only this shop and reports null while a read is unavailable', () => {
    const counts = merchantShopWorkCounts(
      [enquiry({ shop_id: 'shop-1', shop_unread: 1 }), enquiry({ shop_id: 'shop-2', shop_unread: 3 }), enquiry({ shop_id: 'shop-1' })],
      [rfq({ shop_id: 'shop-1' }), rfq({ shop_id: 'shop-1', quote_status: 'sent' }), rfq({ shop_id: 'shop-2' })],
      'shop-1',
      NOW,
    );
    expect(counts).toEqual({ needsReply: 1, quoteNeeded: 1 });
    expect(merchantShopWorkCounts(null, null, 'shop-1', NOW)).toEqual({ needsReply: null, quoteNeeded: null });
  });

  it('words the queue summary honestly for unknown, empty, one and many', () => {
    expect(workQueueSummary(null, 'needs a reply', 'need a reply')).toBe('Open the queue');
    expect(workQueueSummary(0, 'needs a reply', 'need a reply')).toBe('Nothing waiting');
    expect(workQueueSummary(1, 'needs a reply', 'need a reply')).toBe('1 needs a reply');
    expect(workQueueSummary(3, 'needs a reply', 'need a reply')).toBe('3 need a reply');
  });
});

describe('E-02 shop enquiries link row', () => {
  it('summarises the conversation count', () => {
    expect(shopEnquiriesSummary(0)).toBe('Your shop conversations will appear here.');
    expect(shopEnquiriesSummary(1)).toBe('1 conversation · View all');
    expect(shopEnquiriesSummary(6)).toBe('6 conversations · View all');
  });
});
