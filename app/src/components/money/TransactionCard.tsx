import { View } from 'react-native';
import { Badge, Button, Card, Text } from '../ui';
import type { MoneyOpenTarget, MoneyTransactionView } from '../../features/money/transactionPresentation';
import { useTheme } from '../../theme';

export function TransactionCard({ transaction, onOpen }: {
  transaction: MoneyTransactionView;
  onOpen?: (target: MoneyOpenTarget) => void;
}) {
  const t = useTheme();
  return (
    <Card gap={t.spacing.sm}>
      <Text variant="calloutStrong" critical>{transaction.title}</Text>
      <Text variant="title3" tabular critical>{transaction.amountText}</Text>
      <Badge label={transaction.statusLabel} tone={transaction.tone} dot />
      {transaction.qualifiers.map((item, index) => <Text key={index} variant="footnote" color="muted" critical>{item}</Text>)}
      {[...transaction.breakdownRows, ...transaction.metadataRows].map((row, index) => (
        <View key={index} style={{ gap: 2 }}>
          <Text variant="caption" color="muted" critical>{row.label}</Text>
          <Text variant="footnote" critical>{row.value}</Text>
        </View>
      ))}
      {transaction.openTarget && onOpen ? (
        <Button title="Open details" variant="outline" onPress={() => onOpen(transaction.openTarget!)} />
      ) : null}
    </Card>
  );
}
