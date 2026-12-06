import { useEffect, useState } from 'react';
import { Card, ListItem, Text } from '../../components/ui';
import { useTheme } from '../../theme';
import { merchantShopWorkCounts, workQueueSummary } from './merchantQueues';

interface MerchantWorkQueuesProps {
  shopId: string;
  enquiriesEnabled: boolean;
  rfqEnabled: boolean;
  /** True once the shop read is current; counts are fetched then. */
  refreshKey: boolean;
  onOpenEnquiries: () => void;
  onOpenRfqs: () => void;
}

/** Daily work queues shown first on the shop workspace when the CX merchant switch is ON. */
export default function MerchantWorkQueues({
  shopId,
  enquiriesEnabled,
  rfqEnabled,
  refreshKey,
  onOpenEnquiries,
  onOpenRfqs,
}: MerchantWorkQueuesProps) {
  const t = useTheme();
  const [counts, setCounts] = useState<{ needsReply: number | null; quoteNeeded: number | null }>({
    needsReply: null,
    quoteNeeded: null,
  });

  useEffect(() => {
    if (!refreshKey) return;
    let active = true;
    // Counts are a convenience: a failed read leaves the queue row without a number.
    // The api modules load lazily so the workspace screen keeps its existing module graph.
    const enquiryRead = enquiriesEnabled
      ? Promise.resolve()
          .then(() => (require('../shops/api') as typeof import('../shops/api')).listShopProductEnquiries())
          .catch(() => null)
      : Promise.resolve(null);
    const rfqRead = rfqEnabled
      ? Promise.resolve()
          .then(() => (require('../rfq/api') as typeof import('../rfq/api')).listMySupplierRfqs())
          .catch(() => null)
      : Promise.resolve(null);
    void Promise.all([enquiryRead, rfqRead]).then(([enquiries, rfqs]) => {
      if (active) setCounts(merchantShopWorkCounts(enquiries, rfqs, shopId, Date.now()));
    });
    return () => { active = false; };
  }, [refreshKey, shopId, enquiriesEnabled, rfqEnabled]);

  return (
    <Card gap={t.spacing.sm}>
      <Text variant="title3" accessibilityRole="header">{'Today\u2019s work'}</Text>
      <ListItem
        cx
        icon="chatbubble-ellipses-outline"
        title="Customer enquiries"
        subtitle={enquiriesEnabled ? workQueueSummary(counts.needsReply, 'needs a reply', 'need a reply') : 'History only while enquiries are turned off'}
        chevron
        onPress={onOpenEnquiries}
      />
      <ListItem
        cx
        icon="document-text-outline"
        title="Supplier RFQs"
        subtitle={rfqEnabled ? workQueueSummary(counts.quoteNeeded, 'needs a quote', 'need a quote') : 'History only while RFQs are turned off'}
        chevron
        onPress={onOpenRfqs}
      />
    </Card>
  );
}
