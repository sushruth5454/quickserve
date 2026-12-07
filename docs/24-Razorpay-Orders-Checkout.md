# 24 · Razorpay Orders + Standard Checkout

**Status:** Findings and a CI fix. No payment-flow code change.
**Branch:** `lane/razorpay-orders-checkout` (based on `origin/main`).

## 1. Scope and finding

The brief asked to migrate customer payments from Razorpay Payment Links to Orders API + Standard Checkout, behind a default-OFF switch. Reading `origin/main` shows the migration is already done:

| Area | Evidence on main |
|---|---|
| Order creation | `supabase/functions/create-payment/index.ts` calls `razorpay("/orders", …)` with `receipt = payments.id` and `notes` (booking, pack, payment, purpose, schedule). Introduced in commit `0356a5ed` (2026-11-16). |
| Checkout | `short_url` is a hosted checkout URL built from `CHECKOUT_PAGE_URL` with `o` (order id), `k`, `a`, `d`, `v`, `c`. The app opens it with `expo-web-browser`, as before. |
| Amount | Computed server-side by `prepare_payment` / `prepare_due_payment` / sports prepare RPCs. The client never sends an amount. |
| Idempotency | `prepare_payment` (`0147_o16_cap_prepare_oorva.sql`) takes `_lock_booking`, reuses a `created` row with a non-null `short_url` and matching purpose/amount/quote, and otherwise fails the old row and inserts a new one. Sports paths also guard `razorpay_link_id is null`. |
| Verification | `verify-payment` checks `razorpay_signature` (HMAC-SHA256 of `order_id|payment_id`, timing-safe), fetches the payment, checks `order_id`, captures if authorized, then calls `record_payment_paid`. |
| Webhook | `razorpay-webhook` verifies `X-Razorpay-Signature` on the raw body, dedupes on `X-Razorpay-Event-Id`, and settles on `order.paid` (and `payment_link.paid` for legacy links). |

The remaining stale reference was `.github/workflows/razorpay-check.yml`, a manual diagnostic. It probed `/payment_links` (added 2026-11-15, before the migration). In test mode that call returns `429 RATE_LIMIT_EXCEEDED: test mode limit of 30 reached for payment_link`, which Razorpay documents as a per-business cap on Payment Links. That is the failure in run 47643669585. It did not reflect the app path.

## 2. Changes in this lane

- `razorpay-check.yml`: the credentials probe now calls `GET /v1/orders?count=1`, and the creation step now calls `POST /v1/orders` (amount 100 paise, never paid). Both use the same auth as before, and the step still prints only status, code and description.

## 3. Why no `razorpay_orders_checkout` switch

The brief's OFF state ("today's payment-link flow byte-for-byte") does not exist in the app. Adding a switch whose OFF branch recreates Payment Links would bring back the 30-link test-mode cap and the production risk of two checkout systems. A switch would only add a branch with no working counterpart, so it was not built. If the owner wants a kill-switch for Orders, the safer design is a feature flag that disables `create-payment` for new checkouts with a clear 503, not a return to links.

## 4. Money-safety review of the attach race (non-sports)

In `create-payment/index.ts`, if the attach `update ... eq("status","created")` matches no row (a concurrent checkout retired this attempt), the losing order id is written to the failed row with `cancel_link_pending = true` and the client gets 409. No losing `short_url` is returned, so the customer cannot pay that order. `cancelRetiredLinks` (`_shared/razorpay.ts:108`) skips `order_` and `plink_demo_` ids and calls `/payment_links/{id}/cancel` only for other ids (legacy links), so the stale order is not cancelled and expires unpaid. Residual risk, corrected after reading the SQL: if a leaked losing-order URL is paid, `record_payment_paid` (latest definition `supabase/migrations/0146_o16_cap_oorva.sql:617`) does not settle the failed row. The row is not `created`, so the code takes the "duplicate capture" branch (about line 676): it inserts a separate `paid` row with `extra-capture:` and calls `_queue_refund`, so the customer is refunded. The customer is not charged for a stale order, but a refund takes time and the event is logged.

## 5. Sequence (current, unchanged)

1. App → `create-payment` (`booking_id`, `purpose`).
2. `prepare_payment` locks the booking and returns or inserts a `payments` row (amount server-side).
3. Edge function → Razorpay `POST /v1/orders`; attaches `razorpay_link_id = order_id`, `short_url`.
4. App opens `short_url` (checkout page) → customer pays.
5. Checkout callback → `verify-payment` (HMAC, fetch, capture, record).
6. Razorpay webhook `order.paid` → `razorpay-webhook` (source of truth if the browser closed).

## 6. Owner steps to verify one test-mode payment

1. Run **Razorpay credentials check** (`workflow_dispatch`). Expect `credentials accepted` and `order created: status 200, order status created`.
2. Use a test-mode build (not Expo Go demo mode; `EXPO_PUBLIC_DEMO_PAYMENT` unset) and start a visit-fee payment for a test booking.
3. Pay with a Razorpay test card. Confirm the `payments` row moves to `paid`, with `razorpay_link_id` set to an `order_` id.
4. Check webhook delivery in the Razorpay dashboard; the `X-Razorpay-Event-Id` should show as processed once.

## 7. Configuration (test now, production later)

Payments run through the real Razorpay gateway in every environment. Moving from test to production changes credentials and configuration only, not code.

| Setting | Where | Test (DEMO project, now) | Production (go-live) |
|---|---|---|---|
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | GitHub repo secrets → `deploy-backend.yml` sets them as function secrets | `rzp_test_…` keys | `rzp_live_…` keys |
| `RAZORPAY_WEBHOOK_SECRET` | GitHub repo secret → function secret | Secret of the test-mode webhook | Secret of the live-mode webhook |
| Razorpay webhook | Razorpay dashboard (test / live mode separately) | URL `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`, events `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`, `payment.dispute.created`, `payment.dispute.won`, `payment.dispute.lost` (the events `razorpay-webhook` handles) | Same URL on the production project, created in live mode |
| `CHECKOUT_PAGE_URL` | GitHub repo **variable** → `deploy-backend.yml` sets it as a function secret on every deploy | `https://sushruth5454.github.io/quickserve/checkout/` (GitHub Pages, from `web/checkout/`) | A company-controlled HTTPS domain serving `web/checkout/` (audit WS6-13 / WS9-23) |
| `RAZORPAYX_ACCOUNT_NUMBER`, `RAZORPAYX_WEBHOOK_SECRET` | GitHub repo secrets → function secrets | Needed only to test provider payouts | Live RazorpayX values |
| `EXPO_PUBLIC_DEMO_PAYMENT` | GitHub repo variable → app build | **Unset** (real gateway) | Unset |

`create-payment` fails closed with `503 Checkout is temporarily unavailable.` when `CHECKOUT_PAGE_URL` is missing; the deploy workflow now always sets it from the repo variable.

## 8. Risks and open items

- Live rollout is unchanged; no migration was added.
- A paid losing-attempt order (section 4) is auto-refunded by the duplicate-capture branch, not kept. Sports paths were not reviewed in this lane.
- CI for this lane: Lane CI 47668236705 and E2E web (local Supabase) 47668240376 green on `8f5891d0`. Tests run only in GitHub Actions.
