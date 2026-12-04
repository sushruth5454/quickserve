# Oorva — Application Screen Inventory

| Field | Value |
|---|---|
| Baseline | `main` a6763f11 (4 Dec 2026) |
| Source | Every `.tsx` file under `app/app` (89 routes, 5 layouts), following re-exports to the rendered screen component |
| Roles | Inferred from route group, guards and purpose |
| Flags | `isOn()`/`useFeature()` gates found in the screen file; "—" does not rule out parent-layout or backend gating |

Companion to [doc 20](../../../20-Oorva-UX-Audit-and-Redesign-Blueprint.md).

## Routes

| Route | Route file | Screen component | User role(s) (inferred) | Main purpose | Feature flag(s) found |
|---|---|---|---|---|---|
| `/login` | `app/app/(auth)/login.tsx` | `app/src/features/platformScreens/AuthLoginScreen.tsx` | any | Enter phone number to sign in | `oorva_auth_ux` |
| `/role` | `app/app/(auth)/role.tsx` | `app/src/features/platformScreens/AuthRoleScreen.tsx` | any | Choose account role | — |
| `/verify` | `app/app/(auth)/verify.tsx` | `app/src/features/platformScreens/AuthVerifyScreen.tsx` | any | Verify sign-in OTP | — |
| `/` | `app/app/(customer)/index.tsx` | `app/src/features/home/HomeV2.tsx` (or `LegacyHome`) | customer / guest | Browse services and marketplace | home flags in route |
| `/account` | `app/app/(customer)/account.tsx` | `app/src/components/GuestGate.tsx` → `AccountScreen` | customer / guest | Customer account | `oorva_brand`, `oorva_account_ux`, `merchant_staff`, `sports`, `products`, `product_rfq` |
| `/bookings` | `app/app/(customer)/bookings.tsx` | `app/src/components/GuestGate.tsx` → `UnifiedActivityScreen` | customer / guest | View activity and bookings | — |
| `/search` | `app/app/(customer)/search.tsx` | `app/src/features/search/SearchScreen.tsx` | customer / guest | Search marketplace | — |
| `/business-tools` | `app/app/(provider)/business-tools.tsx` | `app/src/features/identityScreens/ProviderBusinessToolsScreen.tsx` | provider | Provider business tools | — |
| `/dashboard` | `app/app/(provider)/dashboard.tsx` | `app/src/features/providerDashboard/ProviderDashboard.tsx` | provider | Provider job dashboard | `merchant_staff`, `oorva_brand`, `oorva_provider_ux` |
| `/earnings` | `app/app/(provider)/earnings.tsx` | `app/src/features/moneyScreens/ProviderEarningsScreen.tsx` | provider / owner | Provider earnings | — |
| `/pro-account` | `app/app/(provider)/pro-account.tsx` | `app/src/components/AccountScreen.tsx` | provider | Provider account | `oorva_brand`, `oorva_account_ux`, `merchant_staff`, `sports`, `products`, `product_rfq` |
| `/admin/ai` | `app/app/admin/ai.tsx` | `app/src/features/communicationScreens/AdminAiScreen.tsx` | admin | AI administration | — |
| `/admin/audit` | `app/app/admin/audit.tsx` | `app/src/features/moneyScreens/AdminAuditScreen.tsx` | admin | Review financial audit data | — |
| `/admin/booking/:id` | `app/app/admin/booking/[id].tsx` | `app/src/features/moneyScreens/AdminBookingDetailScreen.tsx` | admin | Inspect booking | — |
| `/admin/bookings` | `app/app/admin/bookings.tsx` | `app/src/features/moneyScreens/AdminBookingsScreen.tsx` | admin | Manage bookings | — |
| `/admin/category/:id` | `app/app/admin/category/[id].tsx` | `app/src/features/communicationScreens/AdminCategoryDetailScreen.tsx` | admin | Edit category | — |
| `/admin/coins` | `app/app/admin/coins.tsx` | `app/src/features/moneyScreens/AdminCoinsScreen.tsx` | admin | Manage coin balances | — |
| `/admin/commission` | `app/app/admin/commission.tsx` | `app/src/features/moneyScreens/AdminCommissionScreen.tsx` | admin | Configure commissions | — |
| `/admin/documents` | `app/app/admin/documents.tsx` | `app/src/features/identityScreens/AdminDocumentsScreen.tsx` | admin | Review provider documents | — |
| `/admin/features` | `app/app/admin/features.tsx` | `app/src/features/communicationScreens/AdminFeaturesScreen.tsx` | admin | Manage feature flags | — |
| `/admin/fees` | `app/app/admin/fees.tsx` | `app/src/features/moneyScreens/AdminFeesScreen.tsx` | admin | Configure fees | — |
| `/admin/geography` | `app/app/admin/geography.tsx` | `app/src/features/communicationScreens/AdminGeographyScreen.tsx` | admin | Manage service geography | — |
| `/admin` | `app/app/admin/index.tsx` | `app/src/features/communicationScreens/AdminIndexScreen.tsx` | admin | Admin landing page | — |
| `/admin/payouts` | `app/app/admin/payouts.tsx` | `app/src/features/moneyScreens/AdminPayoutsScreen.tsx` | admin | Manage payouts | — |
| `/admin/people` | `app/app/admin/people.tsx` | `app/src/features/identityScreens/AdminPeopleScreen.tsx` | admin | Manage people | — |
| `/admin/refunds` | `app/app/admin/refunds.tsx` | `app/src/features/moneyScreens/AdminRefundsScreen.tsx` | admin | Review refunds | — |
| `/admin/rfqs` | `app/app/admin/rfqs.tsx` | `app/src/features/marketplaceScreens/AdminRfqsScreen.tsx` | admin | Manage product RFQs | — |
| `/admin/rules` | `app/app/admin/rules.tsx` | `app/src/features/communicationScreens/AdminRulesScreen.tsx` | admin | Manage platform rules | — |
| `/admin/services` | `app/app/admin/services.tsx` | `app/src/features/communicationScreens/AdminServicesScreen.tsx` | admin | Manage services | — |
| `/admin/settings/branding` | `app/app/admin/settings/branding.tsx` | `app/src/features/adminBranding/BrandingScreen.tsx` | admin | Configure branding | — |
| `/admin/settings` | `app/app/admin/settings/index.tsx` | `app/src/features/adminBranding/SettingsScreen.tsx` | admin | Admin settings | — |
| `/admin/shops` | `app/app/admin/shops.tsx` | `app/src/features/marketplaceScreens/AdminShopsScreen.tsx` | admin | Manage shops | — |
| `/admin/sports` | `app/app/admin/sports.tsx` | `app/src/features/sportsScreens/AdminSportsScreen.tsx` | admin | Manage sports listings | — |
| `/admin/support/:id` | `app/app/admin/support/[id].tsx` | `app/src/components/SupportConversation.tsx` | admin | Respond to support case | — |
| `/admin/support` | `app/app/admin/support/index.tsx` | `app/src/features/communicationScreens/AdminSupportIndexScreen.tsx` | admin | Triage support cases | — |
| `/assistant-history` | `app/app/assistant-history.tsx` | `app/src/features/platformScreens/AssistantHistoryScreen.tsx` | customer / guest | Review assistant history | — |
| `/assistant` | `app/app/assistant.tsx` | `app/src/features/platformScreens/AssistantScreen.tsx` | customer / guest | Ask the assistant | — |
| `/book/:providerServiceId` | `app/app/book/[providerServiceId].tsx` | `app/src/features/booking/book/BookScreen.tsx` | customer | Book provider service | — |
| `/book-fixed/:providerServiceId` | `app/app/book-fixed/[providerServiceId].tsx` | `app/src/features/serviceScreens/BookFixedDetailScreen.tsx` | customer | Book fixed-price service | — |
| `/booking/:id` | `app/app/booking/[id].tsx` | `app/src/features/bookingDetail/BookingDetailScreen.tsx` | customer / provider | Booking detail and actions | — |
| `/byo/:token` | `app/app/byo/[token].tsx` | `app/src/features/platformScreens/ByoDetailScreen.tsx` | guest / customer | Token-based BYO flow | — |
| `/category/:slug` | `app/app/category/[slug].tsx` | `app/src/features/marketplaceScreens/CategoryDetailScreen.tsx` | customer / guest | Browse category providers | — |
| `/chat/:bookingId` | `app/app/chat/[bookingId].tsx` | `app/src/features/communicationScreens/ChatDetailScreen.tsx` | customer / provider | Booking conversation | — |
| `/coins` | `app/app/coins.tsx` | `app/src/features/identityScreens/CoinsScreen.tsx` | customer | View coins | — |
| `/creators` | `app/app/creators.tsx` | `app/src/features/creators/CreatorsScreen.tsx` | creator / customer | Creator listings | — |
| `/earnings-statement` | `app/app/earnings-statement.tsx` | `app/src/features/moneyScreens/EarningsStatementScreen.tsx` | provider | View earnings statement | — |
| `/enquiry/:id` | `app/app/enquiry/[id].tsx` | `app/src/features/marketplaceScreens/EnquiryDetailScreen.tsx` | customer / merchant | Product enquiry detail | — |
| `/info/:topic` | `app/app/info/[topic].tsx` | `app/src/features/identityScreens/InfoDetailScreen.tsx` | any | Help/legal information | — |
| `/jobs` | `app/app/jobs.tsx` | `app/src/features/identityScreens/JobsScreen.tsx` | provider | Provider jobs | — |
| `/location` | `app/app/location.tsx` | `app/src/features/platformScreens/LocationScreen.tsx` | customer | Select service location | — |
| `/merchant-calendar` | `app/app/merchant-calendar.tsx` | `app/src/features/serviceScreens/MerchantCalendarScreen.tsx` | merchant | Shop calendar | — |
| `/merchant-enquiries` | `app/app/merchant-enquiries.tsx` | `app/src/features/marketplaceScreens/MerchantEnquiriesScreen.tsx` | merchant | Manage customer enquiries | — |
| `/merchant-job/:id` | `app/app/merchant-job/[id].tsx` | `app/src/features/identityScreens/MerchantJobDetailScreen.tsx` | merchant | Merchant job detail | — |
| `/merchant-rfqs` | `app/app/merchant-rfqs.tsx` | `app/src/features/marketplaceScreens/MerchantRfqsScreen.tsx` | merchant | Review incoming RFQs | — |
| `/merchant-shop` | `app/app/merchant-shop.tsx` | `app/src/features/marketplaceScreens/MerchantShopScreen.tsx` | merchant | Manage shop | — |
| `/merchant-staff` | `app/app/merchant-staff.tsx` | `app/src/features/identityScreens/MerchantStaffScreen.tsx` | merchant / provider | Manage business staff | — |
| `/merchant-work` | `app/app/merchant-work.tsx` | `app/src/features/identityScreens/MerchantWorkScreen.tsx` | merchant | View assigned business work | — |
| `/notifications` | `app/app/notifications.tsx` | `app/src/features/communicationScreens/NotificationsScreen.tsx` (wrapped by `RouteErrorBoundary`) | any | View notifications | — |
| `/onboarding` | `app/app/onboarding.tsx` | `app/src/features/identityScreens/OnboardingScreen.tsx` | provider | Provider onboarding | — |
| `/product/:id` | `app/app/product/[id].tsx` | `app/src/features/marketplaceScreens/ProductDetailScreen.tsx` | customer / guest | Product detail | — |
| `/products` | `app/app/products.tsx` | `app/src/features/marketplaceScreens/ProductsScreen.tsx` | customer / guest | Browse products | — |
| `/proposal/:id` | `app/app/proposal/[id].tsx` | `app/src/features/serviceScreens/ProposalDetailScreen.tsx` | provider / customer | Proposal detail | — |
| `/proposal/compose/:requestId` | `app/app/proposal/compose/[requestId].tsx` | `app/src/features/serviceScreens/ProposalComposeDetailScreen.tsx` | provider | Compose proposal | — |
| `/proposal-delivery/:id` | `app/app/proposal-delivery/[id].tsx` | `app/src/features/serviceScreens/ProposalDeliveryDetailScreen.tsx` | provider | Deliver proposal work | — |
| `/provider/:id` | `app/app/provider/[id].tsx` | `app/src/features/providerProfile/ProviderProfileScreen.tsx` | customer / guest | Public provider profile | — |
| `/provider-profile/:section` | `app/app/provider-profile/[section].tsx` | `app/src/features/identityScreens/ProviderProfileDetailScreen.tsx` | provider | Edit provider profile section | — |
| `/provider-profile` | `app/app/provider-profile/index.tsx` | `app/src/features/identityScreens/ProviderProfileIndexScreen.tsx` | provider | Provider profile setup | — |
| `/quote/:bookingId` | `app/app/quote/[bookingId].tsx` | `app/src/features/serviceScreens/QuoteDetailScreen.tsx` | provider / customer | Quote detail | — |
| `/receipt/:paymentId` | `app/app/receipt/[paymentId].tsx` | `app/src/features/moneyScreens/ReceiptDetailScreen.tsx` | customer | Payment receipt | — |
| `/recurring/:id` | `app/app/recurring/[id].tsx` | `app/src/features/serviceScreens/RecurringDetailScreen.tsx` | customer / provider | Recurring booking detail | — |
| `/recurring/new/:providerServiceId` | `app/app/recurring/new/[providerServiceId].tsx` | `app/src/features/serviceScreens/RecurringNewDetailScreen.tsx` | customer | Create recurring booking | — |
| `/recurring/provider/:id` | `app/app/recurring/provider/[id].tsx` | `app/src/features/serviceScreens/RecurringProviderDetailScreen.tsx` | provider | Manage provider recurring plan | — |
| `/request/:id` | `app/app/request/[id].tsx` | `app/src/features/serviceScreens/RequestDetailScreen.tsx` | customer / provider | Service request detail | — |
| `/request/new` | `app/app/request/new.tsx` | `app/src/features/serviceScreens/RequestNewScreen.tsx` | customer | Create service request | — |
| `/rfq/:id` | `app/app/rfq/[id].tsx` | `app/src/features/marketplaceScreens/RfqDetailScreen.tsx` | customer / merchant | RFQ detail | — |
| `/rfq/merchant/:id` | `app/app/rfq/merchant/[id].tsx` | `app/src/features/marketplaceScreens/RfqMerchantDetailScreen.tsx` | merchant | Respond to RFQ | — |
| `/rfq/new` | `app/app/rfq/new.tsx` | `app/src/features/marketplaceScreens/RfqNewScreen.tsx` | customer | Create RFQ | — |
| `/shop/:id` | `app/app/shop/[id].tsx` | `app/src/features/marketplaceScreens/ShopDetailScreen.tsx` | customer / guest | Shop detail | — |
| `/shop` | `app/app/shop/index.tsx` | `app/src/features/marketplaceScreens/ShopIndexScreen.tsx` | customer / guest | Browse shops | — |
| `/sports/:activity` | `app/app/sports/[activity].tsx` | `app/src/features/sportsScreens/SportsDetailScreen.tsx` | customer / guest | Sports activity detail | — |
| `/sports/bookings` | `app/app/sports/bookings.tsx` | `app/src/features/sportsScreens/SportsBookingsScreen.tsx` | customer | Sports bookings/requests | — |
| `/sports` | `app/app/sports/index.tsx` | `app/src/features/sportsScreens/SportsIndexScreen.tsx` | customer / guest | Discover sports and venues | `sports`, `oorva_sports_ux`, `oorva_brand`, `merchant_staff`, `sports_online_payments` |
| `/sports/manage` | `app/app/sports/manage.tsx` | `app/src/features/sports/manage/SportsVenueManagementScreen.tsx` | venue owner | Manage sports venue | — |
| `/sports-booking/:id` | `app/app/sports-booking/[id].tsx` | `app/src/features/sportsScreens/SportsBookingDetailScreen.tsx` | customer / venue owner | Sports booking detail | — |
| `/sports-checkout/:id` | `app/app/sports-checkout/[id].tsx` | `app/src/features/sportsScreens/SportsCheckoutDetailScreen.tsx` | customer | Sports checkout | — |
| `/support/:id` | `app/app/support/[id].tsx` | `app/src/features/communicationScreens/SupportDetailScreen.tsx` | customer / provider | Support conversation | — |
| `/support` | `app/app/support/index.tsx` | `app/src/features/communicationScreens/SupportIndexScreen.tsx` | customer / provider | Browse support requests | — |
| `/support/new` | `app/app/support/new.tsx` | `app/src/features/communicationScreens/SupportNewScreen.tsx` (wrapped by `RouteErrorBoundary`) | any | Create support request | — |
| `/top-rated` | `app/app/top-rated.tsx` | `app/src/features/marketplaceScreens/TopRatedScreen.tsx` | customer / guest | Browse top-rated providers | — |
| `/venue/:id` | `app/app/venue/[id].tsx` | `app/src/features/sports/SportsVenueBookingScreen.tsx` | customer / guest | Venue booking | — |

## Layouts

| Layout file | Navigator | Tabs / notes |
|---|---|---|
| `app/app/_layout.tsx` | Stack | Root stack; auth, customer, provider, booking/chat and other routes |
| `app/app/(auth)/_layout.tsx` | Stack | `login`, `verify`, `role` |
| `app/app/(customer)/_layout.tsx` | Tabs | Home, Search, Bookings, Account |
| `app/app/(provider)/_layout.tsx` | Tabs | Jobs, Earnings, Me; Business tools hidden from tabs |
| `app/app/admin/_layout.tsx` | Stack | Admin-gated stack |
