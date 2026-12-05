import React from 'react';
import { Button, Card, ListItem, Section, Text } from '../../../components/ui';
import { DeliverySection } from '../DeliverySection';
import { selectDeliveryFooterAction, type BookingUiCapabilities } from '../capabilities';
import { bookingTermsPlacement } from '../BookingDetailScreen';

jest.mock('../../../branding/useBrandIdentity', () => ({ useBrandIdentity: () => ({ displayName: 'QuickServe', source: 'legacy' }) }));
jest.mock('../../../components/ui', () => ({
  BottomSheet: 'BottomSheet',
  Button: 'Button',
  Card: 'Card',
  ListItem: 'ListItem',
  Section: 'Section',
  Text: 'Text',
  TextArea: 'TextArea',
}));
jest.mock('react-native', () => ({ View: 'View' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-router', () => ({ router: {}, useLocalSearchParams: () => ({}) }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  FadeInDown: { duration: () => undefined },
}));
jest.mock('../../../lib/api', () => ({}));
jest.mock('../../../lib/auth', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../../../lib/config', () => ({ isDemoMode: false }));
jest.mock('../../../lib/fixedBooking', () => ({}));
jest.mock('../../../lib/haptics', () => ({ haptics: {} }));
jest.mock('../../../lib/money', () => ({}));
jest.mock('../../../lib/coins', () => ({}));
jest.mock('../../../lib/creatorRevisions', () => ({}));
jest.mock('../../../lib/payments', () => ({ usePayment: () => jest.fn() }));
jest.mock('../../../lib/useEntityRefresh', () => ({ useEntityRefresh: () => ({}) }));
jest.mock('../../../lib/pricing', () => ({}));
jest.mock('../../../lib/push', () => ({}));
jest.mock('../../../lib/schedule', () => ({}));
jest.mock('../../../lib/unreadContext', () => ({ useUnread: () => ({}) }));
jest.mock('../../../theme', () => ({ useTheme: () => ({ spacing: {}, colors: {}, radii: {} }) }));
jest.mock('../../merchantStaff/api', () => ({}));
jest.mock('../../money/moneyReadback', () => ({}));
jest.mock('../ActionsRow', () => ({ ActionsRow: 'ActionsRow', OtpCard: 'OtpCard' }));
jest.mock('../CancelSection', () => ({ CancelSection: 'CancelSection' }));
jest.mock('../PaymentsSection', () => ({ PaymentsSection: 'PaymentsSection' }));
jest.mock('../StatusHeader', () => ({ StatusHeader: 'StatusHeader' }));
jest.mock('../../../components/QuoteView', () => ({ QuoteView: 'QuoteView' }));
jest.mock('../../../components/status', () => ({ statusLabel: {} }));
jest.mock('../../../components/UnreadChat', () => ({ ChatButton: 'ChatButton' }));

describe('booking delivery section', () => {
  it('termsBeforeHistory', () => {
    expect(bookingTermsPlacement(true)).toBe('before-history');
    expect(bookingTermsPlacement(false)).toBe('after-history');
  });

  it('paidAcceptPrerequisite directs an unpaid submitted delivery to payment', () => {
    const state = {
      viewer_role: 'customer',
      can_accept_delivery: false,
      can_pay_due: true,
    } as unknown as BookingUiCapabilities;
    expect(selectDeliveryFooterAction(state, 2500, false)).toBe('pay');
  });

  it('readOnlyWrongActor cannot accept or pay for a delivery', () => {
    const state = {
      viewer_role: 'staff',
      can_accept_delivery: true,
      can_pay_due: true,
    } as unknown as BookingUiCapabilities;
    expect(selectDeliveryFooterAction(state, 2500, false)).toBe('none');
  });

  it('renders each delivered link and the submission time', () => {
    const section = DeliverySection({
      placement: 'delivered',
      links: [
        { title: 'Final edit', url: 'https://files.example.test/final-edit' },
        { title: 'Raw footage', url: 'https://files.example.test/raw-footage' },
      ],
      submittedAt: '2026-11-18T12:00:00.000Z',
      onOpenLink: jest.fn(),
    });

    if (!React.isValidElement<{ title: string; children: React.ReactNode }>(section)) {
      throw new Error(`expected a delivered section element; actual=${JSON.stringify(section)}`);
    }
    const sectionElement = section;
    expect(sectionElement.type).toBe(Section);
    expect(sectionElement.props.title).toBe('Delivered work');
    const cardChild = React.Children.only(sectionElement.props.children);
    if (!React.isValidElement<{ children: React.ReactNode }>(cardChild)) {
      throw new Error(`expected a delivery card element; actual=${JSON.stringify(cardChild)}`);
    }
    const card = cardChild;
    expect(card.type).toBe(Card);
    const rows = React.Children.toArray(card.props.children);
    const [first, second, submitted] = rows;
    if (!React.isValidElement<{ title: string; subtitle: string }>(first)
      || !React.isValidElement<{ title: string; subtitle: string }>(second)) {
      throw new Error(`expected two delivered-link rows; actual=${JSON.stringify(rows)}`);
    }
    if (!React.isValidElement<{ children: React.ReactNode }>(submitted)) {
      throw new Error(`expected a submission-time label; actual=${JSON.stringify(rows)}`);
    }
    expect([first.props.title, second.props.title]).toEqual(['Final edit', 'Raw footage']);
    expect([first.props.subtitle, second.props.subtitle]).toEqual([
      'files.example.test',
      'files.example.test',
    ]);
    expect(submitted.type).toBe(Text);
    const submittedCopy = React.Children.toArray(submitted.props.children);
    const [submittedPrefix, submittedTimestamp] = submittedCopy;
    expect(submittedPrefix).toBe('Submitted ');
    expect(typeof submittedTimestamp).toBe('string');
  });

  it('opens the selected delivered link', () => {
    const onOpenLink = jest.fn();
    const section = DeliverySection({
      placement: 'delivered',
      links: [{ title: 'Final edit', url: 'https://files.example.test/final-edit' }],
      submittedAt: null,
      onOpenLink,
    });
    if (!React.isValidElement<{ children: React.ReactNode }>(section)) {
      throw new Error(`expected a delivered section element; actual=${JSON.stringify(section)}`);
    }
    const cardChild = React.Children.only(section.props.children);
    if (!React.isValidElement<{ children: React.ReactNode }>(cardChild)) {
      throw new Error(`expected a delivery card element; actual=${JSON.stringify(cardChild)}`);
    }
    const row = React.Children.toArray(cardChild.props.children)[0];
    if (!React.isValidElement<{ onPress?: () => void }>(row)) {
      throw new Error(`expected a link row; actual=${JSON.stringify(row)}`);
    }

    expect(row.type).toBe(ListItem);
    row.props.onPress?.();
    expect(onOpenLink).toHaveBeenCalledWith('https://files.example.test/final-edit');
  });

  it('shows the provider payment-default action only when the caller says it is eligible', () => {
    const onPress = jest.fn();
    const action = DeliverySection({
      placement: 'payment-default',
      busy: false,
      onPress,
    });
    if (!React.isValidElement<{ title: string; onPress: () => void }>(action)) {
      throw new Error(`expected a payment-default button; actual=${JSON.stringify(action)}`);
    }
    const button = action;

    expect(button.type).toBe(Button);
    expect(button.props.title).toBe('Customer has not paid — close and get paid');
    button.props.onPress?.();
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
