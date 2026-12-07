import { supabase } from './supabase';
import { adminPageArgs, type AdminPageRequest } from './adminPaging';
import type { CommissionTier, TimeBasedCommissionRates } from './apiTypes';
import type { GoLive } from './onboarding/types';

export interface AdminCommissionConfig {
  founding_days: number;
  tiers: CommissionTier[];
  repeat_discount_bp: number;
  repeat_floor_bp: number;
  time_based: TimeBasedCommissionRates;
  fixed?: { tiers: CommissionTier[] };
  proposal?: { bp: number; cap_paise: number };
}

export interface AdminPlatformFees {
  inspect_quote: number;
  time_based_session: number;
  pack: number;
  proposal: { bp: number; min: number; max: number };
}

export interface AdminCommissionCategory {
  id: string;
  name: string;
  archetype: string;
  active: boolean;
  commission_bp: number | null;
}

export interface AdminFeatures {
  [key: string]: boolean | Record<string, boolean>;
  archetypes: Record<string, boolean>;
}

export interface AdminFeature {
  key: string;
  enabled: boolean;
  label: string;
  description: string;
  group_name: string;
  sort_order: number;
  updated_at: string;
}

export interface AdminDashboard {
  days: number;
  totals: {
    users: number;
    customers: number;
    providers: number;
    providers_verified: number;
    providers_online: number;
    providers_pending: number;
    creators: number;
    bookings: number;
    bookings_active: number;
    disputes_open: number;
    gmv_paise: number;
    gmv_period_paise: number;
    platform_fees_paise: number;
    requests_open: number;
    support_open: number;
    support_unread: number;
    documents_pending?: number;
    shop_approvals_pending?: number;
  };
  daily: { day: string; signups: number; bookings: number; requests: number; paid_paise: number }[];
  top_categories: { name: string; archetype: string; bookings: number }[];
  status: Record<string, number>;
}

export interface AdminCategory {
  id: string;
  name: string;
  slug: string;
  icon: string;
  image_path?: string | null;
  parent_id: string | null;
  vertical: string;
  archetype: string | null;
  pricing_units: string[];
  recurrence_allowed: boolean;
  allowed_frequencies: string[];
  recurring_discount_bp: number | null;
  cancellation_policy: string;
  requires_docs: string[];
  restricted: boolean;
  intake_schema: Record<string, unknown>;
  active: boolean;
  sort_order: number;
  cities: { city: string; live: boolean }[];
  providers: number;
  bookings_30d: number;
  short_name?: string | null;
  merged_into_id?: string | null;
}

interface AdminCategoryUpsertFields {
  name: string;
  icon: string;
  image_path?: string | null;
  parent_id: string | null;
  vertical: string;
  archetype: string | null;
  pricing_units: string[];
  recurrence_allowed: boolean;
  allowed_frequencies: string[];
  recurring_discount_bp: number | null;
  cancellation_policy: string;
  requires_docs: string[];
  restricted: boolean;
  sort_order: number;
  intake_schema: Record<string, unknown>;
}

export type AdminCategoryUpsert = AdminCategoryUpsertFields & (
  | { id?: never; slug: string }
  | { id: string; slug?: never }
);

export interface AdminProvider {
  id: string;
  full_name: string;
  phone: string;
  city: string;
  kyc_status: string;
  admin_review_status: ProviderReviewStatus;
  has_payout_account: boolean;
  suspended: boolean;
  paused: boolean;
  is_online: boolean;
  rating_avg: number;
  rating_count: number;
  jobs_completed: number;
  is_creator: boolean;
  categories: string[];
  submitted_at: string | null;
  created_at: string;
  go_live?: GoLive;
  review_note?: string | null;
}

export type ProviderReviewStatus = 'pending' | 'approved' | 'rejected' | 'needs_clarification';

export interface AdminDocumentQueueItem {
  document_id: string;
  provider_id: string;
  provider_name: string;
  doc_type: string;
  category_id: string | null;
  category_name?: string | null;
  file_path: string;
  expires_on: string | null;
  created_at: string;
}

export interface AdminDocumentType {
  code: string;
  label: string;
  has_expiry: boolean;
}

export interface AdminBooking {
  id: string;
  created_at: string;
  status: string;
  archetype: string;
  category: string;
  customer: string;
  customer_phone: string;
  provider: string;
  total_amount: number;
  paid_paise: number;
  cash_captured_paise: number;
  coins_applied_paise: number;
  demo_captured_paise: number;
  refund_pending_paise: number;
  refund_processing_paise: number;
  refund_completed_paise: number;
  refund_failed_paise: number;
  net_held_paise: number;
  scheduled_at: string | null;
  city: string;
}

export interface AdminStuckRefund {
  refund_id: string;
  payment_id: string;
  booking_id: string | null;
  sports_booking_id: string | null;
  pack_purchase_id: string | null;
  amount: number;
  status: 'failed' | 'processing';
  attempts: number;
  last_error: string | null;
  created_at: string;
  processing_started_at: string | null;
}

export interface AdminStuckTransfer {
  transfer_id: string;
  payout_id: string;
  booking_id: string | null;
  sports_booking_id: string | null;
  pack_purchase_id: string | null;
  amount: number;
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
  processing_started_at: string | null;
  rail: string | null;
  gateway_status: string | null;
}

export interface AdminStuckMoney {
  refunds: AdminStuckRefund[];
  transfers: AdminStuckTransfer[];
}

export interface AdminBookingDetail {
  booking: {
    id: string;
    status: string;
    total_amount: number | null;
    visit_fee: number;
    refund_amount: number;
  };
  category: string;
  customer: { id: string; name: string; phone: string | null };
  provider: { id: string; name: string; phone: string | null };
  address: { line1: string; city: string } | null;
  events: {
    at: string;
    from: string | null;
    to: string;
    note: string | null;
    actor_id: string | null;
    actor_role: 'customer' | 'provider' | 'admin' | 'system';
  }[];
  payments: {
    id: string;
    purpose: string;
    amount: number;
    status: string;
    paid_at: string | null;
    gateway_id: string | null;
    funding_source: string | null;
  }[];
  refunds: {
    id: string;
    payment_id: string;
    amount: number;
    status: string;
    attempts: number;
    last_error: string | null;
    created_at: string;
  }[];
  payouts: {
    id: string;
    gross: number;
    commission: number;
    amount: number;
    status: string;
    release_after: string;
    transferred_at: string | null;
  }[];
  transfers: {
    id: string;
    payout_id: string;
    status: string;
    last_error: string | null;
    attempts: number;
    amount: number;
    rail: string | null;
    gateway_status: string | null;
    transferred_at: string | null;
  }[];
  reversals: {
    id: string;
    payout_transfer_id: string;
    amount: number;
    rail: string;
    status: string;
    attempts: number;
    last_error: string | null;
    created_at: string;
    completed_at: string | null;
  }[];
  receivables: {
    id: string;
    provider_id: string;
    amount: number;
    recovered: number;
    reason: string;
    status: string;
    created_at: string;
  }[];
  payout_recoveries?: {
    id: unknown;
    receivable_id: string;
    payout_transfer_id: string;
    payout_id: string;
    amount: number;
    at: string;
    receivable_status: string;
    payout_status: string;
    transfer_status: string;
  }[];
}

export interface AdminProblemPayout {
  id: string;
  booking_id: string | null;
  sports_booking_id: string | null;
  provider_id: string | null;
  payee_id: string | null;
  provider_name: string | null;
  gross: number;
  commission: number;
  amount: number;
  status: string;
  release_after: string;
  transferred_at: string | null;
  transfers: {
    id: string;
    booking_id: string | null;
    sports_booking_id: string | null;
    pack_purchase_id: string | null;
    status: string;
    last_error: string | null;
    attempts: number;
    amount: number;
    rail: string | null;
    gateway_status: string | null;
    processing_started_at: string | null;
    created_at: string;
  }[];
  payout_recoveries?: {
    id: string;
    receivable_id: string;
    payout_transfer_id: string;
    payout_id: string;
    amount: number;
    at: string;
    receivable_status: string;
    payout_status: string;
    transfer_status: string;
  }[];
}

export interface AdminAuditEntry {
  id: string;
  admin_id: string;
  admin_name: string;
  action: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AdminSupportThread {
  id: string;
  subject: string;
  status: 'open' | 'closed';
  booking_id: string | null;
  user_id: string;
  user_name: string;
  user_phone: string;
  is_provider: boolean;
  admin_unread: number;
  last_message: string;
  last_from_admin: boolean;
  last_message_at: string;
}

export interface SupportThread {
  id: string;
  user_id: string;
  booking_id: string | null;
  subject: string;
  status: 'open' | 'closed';
  user_unread: number;
  admin_unread: number;
  last_message: string;
  last_from_admin: boolean;
  last_message_at: string;
  created_at: string;
}

export interface SupportMessage {
  id: string;
  thread_id: string;
  sender_id: string;
  from_admin: boolean;
  body: string;
  created_at: string;
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const pageArgs = adminPageArgs;

export const amIAdmin = () => rpc<boolean>('am_i_admin');
export const getAppFeatures = () => rpc<AdminFeatures>('get_app_features');

export interface ClientErrorTop {
  fingerprint: string;
  error_name: string | null;
  message: string | null;
  stack: string | null;
  route: string | null;
  first_seen: string;
  last_seen: string;
  events: number;
  occurrences: number;
  installs: number;
}

export interface ClientErrorSummary {
  window_hours: number;
  total_occurrences: number;
  total_events: number;
  top: ClientErrorTop[];
  by_platform: { platform: string; occurrences: number }[];
  by_version: { app_version: string | null; platform: string; occurrences: number }[];
}

export const getClientErrorSummary = (windowHours: number) =>
  rpc<ClientErrorSummary>('admin_client_error_summary', { p_window_hours: windowHours });
export const listFeatures = () => rpc<AdminFeature[]>('admin_list_features');
export const setFeature = (key: string, enabled: boolean) => rpc<AdminFeatures>('admin_set_feature', { p_key: key, p_enabled: enabled });
export const getDashboard = (days = 30) => rpc<AdminDashboard>('admin_dashboard', { p_days: days });
export const getCommissionConfig = () => rpc<AdminCommissionConfig>('admin_get_commission_config');
export const setCommissionConfig = (config: AdminCommissionConfig) =>
  rpc<AdminCommissionConfig>('admin_set_commission', { p_config: config });
export const getPlatformFees = () => rpc<AdminPlatformFees>('admin_get_platform_fees');
export const setPlatformFees = (config: AdminPlatformFees) =>
  rpc<AdminPlatformFees>('admin_set_platform_fees', { p_config: config });
export const listCommissionCategories = () => rpc<AdminCommissionCategory[]>('admin_list_commission_categories');
export const setCategoryCommission = (categoryId: string, bp: number | null) =>
  rpc<void>('admin_set_category_commission', { p_category_id: categoryId, p_bp: bp });
export const listCategories = () => rpc<AdminCategory[]>('admin_list_categories');
export const adminUpsertCategory = (category: AdminCategoryUpsert) =>
  rpc<string>('admin_upsert_category', { p: category });
export const adminReorderCategories = (ids: string[]) =>
  rpc<unknown>('admin_reorder_categories', { p_ids: ids });
export const setCategoryImage = (id: string, imagePath: string | null) =>
  rpc<string | null>('admin_set_category_image', { p_category_id: id, p_image_path: imagePath });
export const setCategoryActive = (id: string, active: boolean) =>
  rpc<void>('admin_set_category_active', { p_category_id: id, p_active: active });
export const setCategoryCity = (id: string, city: string, live: boolean) =>
  rpc<void>('admin_set_category_city', { p_category_id: id, p_city: city, p_live: live });
/** Sets both fields on every call: `null` clears the short name or the merge target. */
export const setCategoryCatalogueFields = (id: string, shortName: string | null, mergedIntoId: string | null) =>
  rpc<void>('admin_set_category_catalogue_fields', { p_category_id: id, p_short_name: shortName, p_merged_into_id: mergedIntoId });
export const listProviders = (filter = 'all', search: string | null = null, page?: AdminPageRequest) =>
  rpc<AdminProvider[]>('admin_list_providers', { p_filter: filter, p_search: search, ...pageArgs(page) });
export const setProviderSuspended = (id: string, suspended: boolean, reason: string) =>
  rpc<void>('set_provider_suspended', { p_provider_id: id, p_suspended: suspended, p_reason: reason });
export const setProviderReview = (id: string, status: Exclude<ProviderReviewStatus, 'pending'>, reason: string | null = null) =>
  rpc<void>('admin_set_provider_review', { p_provider_id: id, p_status: status, p_reason: reason });
export const listDocumentQueue = (page?: AdminPageRequest) =>
  rpc<AdminDocumentQueueItem[]>('admin_list_document_queue', pageArgs(page));
export const reviewDocument = (id: string, approve: boolean, reason: string | null = null, expiresOn: string | null = null) =>
  rpc<void>('admin_review_document', {
    p_document_id: id,
    p_approve: approve,
    p_reason: reason,
    p_expires_on: expiresOn,
  });
export async function listDocumentTypes(): Promise<AdminDocumentType[]> {
  const { data, error } = await supabase
    .from('document_types')
    .select('code, label, has_expiry')
    .order('sort_order');
  if (error) throw new Error(error.message);
  return data as AdminDocumentType[];
}
export async function createProviderDocumentSignedUrl(filePath: string): Promise<string> {
  const { data, error } = await supabase.storage.from('provider-docs').createSignedUrl(filePath, 300);
  if (error) throw new Error(error.message);
  if (!data?.signedUrl) throw new Error('provider document URL is unavailable');
  return data.signedUrl;
}
export const listBookings = (status: string | null = 'all', search: string | null = null) =>
  rpc<AdminBooking[]>('admin_list_bookings', { p_status: status, p_search: search });
export const listStuckMoney = (page?: AdminPageRequest) => rpc<AdminStuckMoney>('admin_list_stuck_money', pageArgs(page));
export const getBooking = (id: string) => rpc<AdminBookingDetail>('admin_get_booking', { p_booking_id: id });
export const resolveDispute = (id: string, outcome: 'denied' | 'partial_refund' | 'full_refund', amount: number | null, note: string) =>
  rpc<void>('resolve_dispute', { p_booking_id: id, p_outcome: outcome, p_refund_amount: amount, p_note: note });
export const listProblemPayouts = (page?: AdminPageRequest) =>
  rpc<{ payouts: AdminProblemPayout[] }>('admin_list_problem_payouts', pageArgs(page));
export const retryPayout = (id: string, note: string) =>
  rpc<{ payout_id: string; status: string; transfer_ids: string[] }>(
    'admin_retry_payout',
    { p_payout_id: id, p_note: note },
  );
export const listAudit = (target: string | null = null, limit = 100, offset?: number) =>
  rpc<AdminAuditEntry[]>('admin_list_audit', {
    p_target: target,
    p_limit: limit,
    ...(offset === undefined ? {} : { p_offset: offset }),
  });
export const listAdminSupport = (status = 'open') =>
  rpc<AdminSupportThread[]>('admin_list_support_threads', { p_status: status });

export async function listSupportThreads(actorId: string): Promise<SupportThread[]> {
  if (!actorId.trim()) throw new Error('A signed-in user is required to view support conversations.');
  const { data, error } = await supabase
    .from('support_threads')
    .select('*')
    .eq('user_id', actorId)
    .order('last_message_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data as SupportThread[];
}

export async function loadSupportConversation(
  threadId: string,
  scope: 'participant' | 'admin',
  actorId: string,
): Promise<{ thread: SupportThread | null; messages: SupportMessage[] }> {
  if (!actorId.trim()) throw new Error('A signed-in user is required to view support conversations.');
  if (!threadId.trim()) return { thread: null, messages: [] };

  let threadQuery = supabase.from('support_threads').select('*').eq('id', threadId);
  if (scope === 'participant') threadQuery = threadQuery.eq('user_id', actorId);
  const { data, error } = await threadQuery.maybeSingle();
  if (error) throw new Error(error.message);

  const thread = data as SupportThread | null;
  if (!thread) return { thread: null, messages: [] };

  const { data: messageRows, error: messageError } = await supabase
    .from('support_messages')
    .select('*')
    .eq('thread_id', threadId)
    .order('created_at');
  if (messageError) throw new Error(messageError.message);
  return { thread, messages: messageRows as SupportMessage[] };
}

export async function getSupportThread(id: string): Promise<SupportThread | null> {
  const { data, error } = await supabase.from('support_threads').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data as SupportThread | null;
}

export async function listSupportMessages(id: string): Promise<SupportMessage[]> {
  const { data, error } = await supabase.from('support_messages').select('*').eq('thread_id', id).order('created_at');
  if (error) throw new Error(error.message);
  return data as SupportMessage[];
}

export const startSupport = (body: string, bookingId: string | null = null, subject: string | null = null) =>
  rpc<string>('support_start', { p_body: body, p_booking_id: bookingId, p_subject: subject });
export const sendSupport = (id: string, body: string) => rpc<void>('support_send', { p_thread_id: id, p_body: body });
export const markSupportRead = (id: string) => rpc<void>('support_mark_read', { p_thread_id: id });
export const setSupportStatus = (id: string, status: 'open' | 'closed') =>
  rpc<void>('support_set_status', { p_thread_id: id, p_status: status });
