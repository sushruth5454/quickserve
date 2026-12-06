import { isValidElement, type ReactElement, type ReactNode } from 'react';
import ProposalDeliveryDetailScreen from '../ProposalDeliveryDetailScreen';
import * as api from '../../../lib/api';
import * as merchantStaff from '../../merchantStaff/api';

const mockFlags: Record<string, boolean> = {};
const mockState = {
  hookIndex: 0,
  states: [] as unknown[],
  effects: new Map<number, () => void>(),
};

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useEffect: (effect: () => void) => {
      mockState.effects.set(mockState.hookIndex++, effect);
    },
    useState: (initial: unknown) => {
      const index = mockState.hookIndex++;
      if (!(index in mockState.states)) mockState.states[index] = initial;
      return [
        mockState.states[index],
        (next: unknown) => {
          mockState.states[index] = typeof next === 'function'
            ? (next as (mockPrevious: unknown) => unknown)(mockState.states[index])
            : next;
        },
      ];
    },
  };
});

jest.mock('expo-router', () => ({
  router: { back: jest.fn() },
  useLocalSearchParams: () => ({ id: 'bk-1' }),
}));
jest.mock('../../../components/ui', () => ({
  Button: 'Button',
  Header: 'Header',
  InlineAlert: 'InlineAlert',
  Input: 'Input',
  Screen: 'Screen',
  Section: 'Section',
  Text: 'Text',
  useToast: () => jest.fn(),
}));
jest.mock('../../../lib/api', () => ({
  getBooking: jest.fn(),
  submitDelivery: jest.fn(),
}));
jest.mock('../../merchantStaff/api', () => ({
  getServiceBookingUiState: jest.fn(),
}));
jest.mock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: (key: string) => mockFlags[key] === true }),
}));
jest.mock('../creatorCx', () => ({
  useCreatorCx: () => mockFlags.oorva_brand === true && mockFlags.oorva_cx_creator === true,
}));

const getServiceBookingUiState = merchantStaff.getServiceBookingUiState as unknown as jest.Mock;
const getBooking = api.getBooking as unknown as jest.Mock;

function setFlags(flags: Record<string, boolean>) {
  Object.keys(mockFlags).forEach((key) => delete mockFlags[key]);
  Object.assign(mockFlags, flags);
}

function renderScreen(): ReactElement<any> {
  mockState.hookIndex = 0;
  return ProposalDeliveryDetailScreen() as ReactElement<any>;
}

async function runEffects() {
  const effects = [...mockState.effects.values()];
  mockState.effects.clear();
  effects.forEach((effect) => effect());
  for (let tick = 0; tick < 5; tick += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function elements(node: ReactNode, out: ReactElement<any>[] = []): ReactElement<any>[] {
  if (Array.isArray(node)) {
    node.forEach((child) => elements(child, out));
  } else if (isValidElement(node)) {
    out.push(node);
    Object.values(node.props as Record<string, unknown>).forEach((value) => {
      if (Array.isArray(value) || isValidElement(value)) elements(value as ReactNode, out);
    });
  }
  return out;
}

function retryAlert(tree: ReactElement) {
  return elements(tree).find((el) => el.type === 'InlineAlert' && el.props.actionLabel === 'Retry');
}

function sendButton(tree: ReactElement) {
  return elements(tree).find((el) => el.type === 'Button' && el.props.title === 'Send to customer');
}

const READY_CAPABILITIES = {
  booking_id: 'bk-1',
  can_submit_delivery: true,
  delivery_review_deadline_at: '2030-01-05T10:00:00Z',
};

beforeEach(() => {
  mockState.hookIndex = 0;
  mockState.states = [];
  mockState.effects.clear();
  setFlags({});
  getServiceBookingUiState.mockReset();
  getBooking.mockReset();
});

describe('F-02 ProposalDeliveryDetailScreen booking-context retry', () => {
  it('F-02 ON: shows retry alert and keeps Send disabled when booking context fails', async () => {
    setFlags({ oorva_brand: true, oorva_cx_creator: true, oorva_creators_ux: true });
    getServiceBookingUiState.mockRejectedValue(new Error('network down'));

    expect(sendButton(renderScreen())?.props.disabled).toBe(true);

    await runEffects();
    const tree = renderScreen();

    expect(retryAlert(tree)?.props.title).toBe('Booking context could not load');
    expect(retryAlert(tree)?.props.tone).toBe('warning');
    expect(sendButton(tree)?.props.disabled).toBe(true);
  });

  it('F-02 ON: Retry reloads the booking context and enables Send once it loads', async () => {
    setFlags({ oorva_brand: true, oorva_cx_creator: true, oorva_creators_ux: true });
    getServiceBookingUiState
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValue(READY_CAPABILITIES);
    getBooking.mockResolvedValue({ status: 'delivery_pending' });

    renderScreen();
    await runEffects();
    const failedAlert = retryAlert(renderScreen());
    expect(failedAlert).toBeDefined();
    expect(getServiceBookingUiState).toHaveBeenCalledTimes(1);
    failedAlert?.props.onAction();

    let tree = renderScreen();
    expect(retryAlert(tree)).toBeUndefined();
    expect(sendButton(tree)?.props.disabled).toBe(true);

    await runEffects();
    tree = renderScreen();

    expect(retryAlert(tree)).toBeUndefined();
    expect(sendButton(tree)?.props.disabled).toBe(false);
    expect(getServiceBookingUiState).toHaveBeenCalledTimes(2);
  });

  it('F-02 OFF (oorva_cx_creator off): no retry alert and Send stays enabled after a failed load', async () => {
    setFlags({ oorva_brand: true, oorva_cx_creator: false, oorva_creators_ux: true });
    getServiceBookingUiState.mockRejectedValue(new Error('network down'));

    renderScreen();
    await runEffects();
    const tree = renderScreen();

    expect(retryAlert(tree)).toBeUndefined();
    expect(sendButton(tree)?.props.disabled).toBe(false);
  });

  it('F-02 brand OFF: legacy behaviour with no retry alert after a failed load', async () => {
    setFlags({ oorva_brand: false, oorva_cx_creator: true, oorva_creators_ux: true });
    getServiceBookingUiState.mockRejectedValue(new Error('network down'));

    renderScreen();
    await runEffects();
    const tree = renderScreen();

    expect(retryAlert(tree)).toBeUndefined();
    expect(sendButton(tree)?.props.disabled).toBe(false);
  });
});
