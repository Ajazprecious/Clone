> Original export audit. The frontend implementation described as pending below has now been completed in the combined project. External configuration, native/provider acceptance and source-data reconciliation remain required. See ../../docs/INTEGRATION-STATUS.md.

# FoodaNaija backend migration brief

Prepared 18 October 2026 from your uploaded `fooda.zip` and backend starter. No GitHub repository exists for this app yet. No live Base44 state or external payment/email account was changed.

## Decision and deliverable

Keep the existing React/Vite storefront and replace Base44 with the included Node.js API, PostgreSQL database and independent worker. Build and validate against a **separate staging environment** before switching customers. This delivery implements the backend and migration tools; it does not claim that your existing frontend has already been migrated or that live provider integrations have passed acceptance tests.

The original exported frontend contains **329 Base44-related source references across 66 files**. All 22 exported schemas match the schemas supplied with the earlier starter. The app includes 15 backend functions and five automation definitions. These dependencies extend beyond the six function names originally listed: authentication, entity permissions, uploads, browser SDK state, platform consent, analytics, LLM usage, push and scheduled workflows all need independent replacements.

Source references below are paths **inside the original `foodanaija.zip`** nested in `fooda.zip`. They are not GitHub links. `docs/base44-dependencies.json` contains the complete source-reference inventory; backend references refer to this package.

Source identity:

- `fooda.zip` SHA-256: `e28dd47cdc6927c5d754bbdeac59ded18766eb5540c5c35c307928ebda306a64`
- Earlier backend starter SHA-256: `c0d923233eff214a36721d73b391331945435bad0ecc9bf96d3228d773825a20`

## P0: findings that change implementation and cutover

1. **The browser supplies financial order data.** `src/pages/Checkout.jsx:336` creates initiated orders; `src/pages/OrderConfirmation.jsx:37` submits `ordersData` to `base44/functions/verifyPayment/entry.ts`. That function can create/update paid food and drink records from browser details without binding all fields, amount, currency and customer to a server-owned checkout. The independent backend calculates totals from catalog records, persists a checkout snapshot, verifies the provider independently and atomically creates food/drink orders exactly once. Raw entity writes cannot mark orders paid.
2. **Rider assignment can race.** `base44/functions/assignRiderToOrder/entry.ts` selects an available rider without transactional reservation; `src/pages/RiderDashboard.jsx:284` also directly updates order assignment. The replacement locks the order/rider and uses a unique partial index for one active delivery per rider. This changes the old effective behavior when riders had multiple simultaneous deliveries; deliberately approve/design batching before relaxing this rule.
3. **Authentication is not exported.** `base44/entities/User.jsonc` extends a Base44 user with a phone field; it is not a full user directory or password export. No User CSV is supplied. New verified accounts or invitations are required. Importing customer emails alone must never create authenticated sessions or administrator roles.
4. **The current snapshot is inconsistent.** Of 4,588 exported records, 120 menu categories and 11 menu items reference absent restaurants; one chef booking references an absent chef. Two riders have multiple active deliveries in the snapshot. Original records are retained, but operational order promotion refuses conflicting assignments. Reconcile the source and re-export into a fresh staging database before final cutover.
5. **Web/mobile origin coupling remains.** `src/api/base44Client.js:1`, `src/lib/AuthContext.jsx:4`, `src/lib/app-params.js`, `src/pages/OAuthConsent.jsx` and `vite.config.js:1` retain Base44-specific auth/platform behavior. Existing mobile wrappers need callback/origin tests; a new backend alone does not remove these dependencies.

## Database and API mapping for all entities

All original records are preserved by `(entity_type,id)` in `entity_records` with original JSON payloads and indexed ownership/reference fields. Operational Order/DrinkOrder records use the normalized `orders` table; accounts, sessions, checkout, payments, reservations, jobs, webhooks, uploads and audit records have dedicated tables/constraints. This hybrid preserves export fidelity while making financial/concurrency rules enforceable. Further catalog normalization can be added through SQL migrations when required by measured query volume.

| Source entity / export count | Main relationships | Replacement API / ownership |
|---|---|---|
| Restaurant / 23 | owner email; menus, categories, orders | Entity API; public approved projection, verified owner maintains, admin approves |
| MenuCategory / 401 | restaurant_id | Entity API; restaurant owner/admin; missing restaurant references require cleanup |
| MenuItem / 353 | restaurant_id, category_id; image array | Entity API; owner/admin; validated category ownership; source of truth for food prices |
| Order / 356 | restaurant, customer, rider, batch/payment reference | Dedicated `/api/orders`, checkout/payments; operational SQL table; generic CRUD blocked |
| Drink / 0 | image; historical drink order snapshots | Admin catalog API; available drinks public; restore active catalog separately if still offered |
| DrinkOrder / 23 | customer, checkout/batch, drink snapshots | Same checkout/payment transaction; admin acceptance/fulfillment; no generic paid-state writes |
| Rider / 15 | verified email, assigned orders, ratings | Admin provisioning; own read and availability endpoint; locked assignment |
| RiderRating / 62 | rider_id, order_id, customer | Delivered-order-only create; own reads; aggregate rating server-side |
| RiderComplaint / 0 | rider_id, rider_email | Own rider submission/read; admin response/status |
| Chef / 0 | owner_email, booking references, profile image | Owner profile submission; admin approval; approved public projection |
| ChefBooking / 1 | chef_id, customer_email | Scoped booking request; admin management; existing orphan needs review; payment workflow deferred |
| SavedAddress / 40 | user_email | Owner-scoped entity API |
| Review / 18 | restaurant_id, customer_email, delivered order | Public safe projection; verified delivered-order create and server aggregate |
| CustomerSupport / 0 | customer_email | Customer submission/read; admin reply/status |
| ChatMessage / 462 | legacy chat_id, customer_email, sender type | New server-derived chat ID; owner/admin access; server/staff sender control |
| Notification / 2,807 | user_email, optional order_id | Owner list and dedicated read marker; server jobs create |
| Message / 1 | restaurant_id | Restaurant owner read; admin maintenance |
| AbandonedCart / 19 | user_email, cart snapshots | Owner entity API; delayed reminder job; no financial authority |
| PlatformSettings / 1 | delivery zones and service tiers | Public read, admin write; used by server pricing |
| PromoCode / 6 | optional assigned email, dates, usage | Admin API; server checkout validation/reservation; not public code enumeration |
| PromoBanner / 0 | optional catalog images / CTA | Active public read; admin maintenance; Base44 LLM content generator requires UI replacement |
| User / no CSV | original schema extension only | `users`, `sessions`, `auth_tokens`; new login/verification/reset/invitation APIs |

## All backend function replacements

Original function source for every row: `base44/functions/<name>/entry.ts`. Shared reconciliation source: `base44/shared/flutterwaveReconcile.ts`. The replacement contains no Base44 SDK or `base44:runtime` import.

| Function | Data / external dependency | Replacement and authorization |
|---|---|---|
| sendPromoNotifications | Restaurant, MenuItem, Order/customer audience, Notification | `src/jobs.js` promo-campaign + admin function entry point; in-app notifications; scheduler opt-in through PROMO_INTERVAL_MINUTES. Current campaign text is simpler than source. |
| aiChatResponse | ChatMessage, Restaurant/MenuItem catalog, InvokeLLM | `/api/chat/ai`, session-derived identity; optional OpenAI text support. AI cart extraction/order proposals are not reproduced; no AI executes payment/order writes. |
| assignRiderToOrder | Order, Rider | `/api/orders/:id/assign` and authorized function entry; `src/commerce.js` transaction, row locks and unique rider assignment constraint |
| verifyPayment | Flutterwave secrets/verify endpoint; Order, DrinkOrder, Notification | `/api/payments/verify` or restricted function payload `{transaction_id}`; server checkout snapshot; exact amount/currency/reference/email/ID verification; `payments` uniqueness and atomic orders/jobs |
| sendRestaurantWelcome | Restaurant approval event, email | Transactional approval hook queues restaurant-welcome; SMTP worker; manual admin function accepts `{restaurant_id}` |
| getMyOrders | Order filtered by authenticated email | Authorized function returns `{orders}`; `/api/orders` also supports scoped paginated food/drink history |
| initiateFlutterwavePayment | Flutterwave public key and client-created reference | `/api/payments/initiate` requires owned server checkout ID; returns authoritative Inline configuration; old function payload rejected |
| flutterwaveWebhook | Flutterwave signature; shared reconciliation | `/api/webhooks/flutterwave`; raw-body signature validation, durable deduplication, queued independent verification. Supports explicitly selected v3 legacy or HMAC mode. |
| reverifyAbandonedPayment | Reference verification and order recovery | Admin function `{reference}`; provider lookup then same atomic finalizer. Only new persisted checkouts are recoverable automatically; source legacy paid/unpaid orders need separate reconciliation. |
| reconcileAbandonedCheckouts | Scheduled initiated-order scan, Flutterwave verify | Worker scans persisted pending/expired checkouts, queues reference checks with age-based frequency; seven-day automatic window; admin function can queue scan |
| sendOrderAlert | New order event, administrator email | Transactional new-order outbox; SMTP jobs to verified admins and restaurant owner; manual admin payload `{order_id}` |
| notifyCustomer | Order/Restaurant/User identity, Notification, native push | Server order transitions create in-app notification jobs; manual admin refresh payload `{order_id}`. Native push/SMS are not configured or implemented. |
| sendAbandonedCartNotification | AbandonedCart, User, Notification, push | Delayed cart-reminder job, rechecks paid checkout, deduplicates in-app reminder; admin payload `{cart_id}`; native push deferred |
| broadcastNotification | User audience, Notification, push | Admin function `{title,message}` queues keyset-paginated, deduplicated in-app broadcast; no arbitrary user endpoint or native push |
| getPublicRestaurants | Public approved restaurant list | `/api/public/restaurants` and scoped entity API for guests; authenticated function compatibility entry returns public projection |

## Storage, authentication and integration dependencies

| Source reference | Replacement / remaining work |
|---|---|
| `src/pages/DashboardMenu.jsx:249`, RestaurantSetup, DashboardSettings and ChefSetup uploads | Multipart `/api/uploads` sanitizes image bytes; persistent media volume. `scripts/migrate-assets.js` provides dry-run inventory and host-restricted copy/rewrite of old HTTPS image references. Expired/blocked URLs require recovery. Shared object storage/media mount before multiple API replicas. |
| `src/pages/Login.jsx:45–108`, `src/lib/AuthContext.jsx`, `src/api/base44Client.js` | Independent scrypt password hashes, verified email, reset tokens, opaque revocable sessions. Replace OTP UI; Google OAuth not implemented. SMTP credential setup and frontend verification/reset pages required. |
| `src/components/customer/VoiceOrderModal.jsx:266`, `SuperAdminPromoBanners.jsx:115` | Base44 InvokeLLM callers need new bounded server endpoints or an unavailable state; only text customer support is implemented here. |
| `src/api/integrations.js` | Core SendEmail/SendSMS/UploadFile/GenerateImage/extraction aliases are SDK exports, not evidence that every alias is actively used. Remove unused aliases; use actual replacement routes/jobs. No public generic SendEmail/LLM proxy. |
| `src/lib/NavigationTracker.jsx:45` | Remove Base44 appLogs or add independent telemetry. No replacement analytics ingestion implemented. |
| `src/pages/SuperAdminUsers.jsx:79–95`, `SuperAdminRiders.jsx:71` | New admin invitations and server-side role changes; source generic User writes/invite APIs do not transfer. |
| `src/components/customer/NotificationBell.jsx`, `InAppNotifier.jsx`, `Notifications.jsx` | Keep polling UI with scoped entity reads; replace read-state writes with dedicated endpoint. Add separate native push/PWA subscription infrastructure if retained. |

The five source workflows map to worker cart reminders, order-created email jobs, five-minute payment reconciliation, optional ten-minute promo campaigns, and restaurant-approval welcome jobs. Worker startup after importing old active carts may create reminders; keep workers stopped until migration review is complete.

## Priorities and safest remaining build order

1. **P0 — staging infrastructure and auth:** provision independent PostgreSQL, API, worker, TLS, persistent media and private backups; apply migrations; create owner through CLI; configure/test SMTP. Frontend login/verification/reset must work before inviting users. Do not import source sessions or auto-promote email lists to privileged roles.
2. **P0 — data cleanup and catalog:** resolve missing restaurants/menus and source rider conflicts; confirm empty Drink/Chef exports reflect reality; export a corrected snapshot. Dry run, stage and verify counts/relations; promote historical orders only after conflicts are resolved. Migrate and inspect image references.
3. **P0 — frontend checkout and payment integration:** use IDs/quantities, new idempotency keys and server snapshots. Configure Flutterwave sandbox keys and webhook mode. Validate duplicate clicks, missing redirects, webhook retries, wrong customer/amount/currency, mixed food/drink batches and promo expiry. Never use browser `ordersData` to finalize a paid order.
4. **P1 — restaurant/admin/rider flows:** replace generic writes with authorized transitions; verify least-privilege access, archiving, refunds review, manual refund evidence, job backlog and one-rider concurrency. Decide explicitly whether multi-stop/batched delivery is needed.
5. **P1 — secondary capabilities:** wire support, chats, addresses, reviews/ratings, chef request UI, campaigns and upload UI. Decide which deferred features are required for launch (Google login, native push, voice cart parsing, chef payments, provider refunds); implement and test them before promising them to customers.
6. **P0 — native PostgreSQL and end-to-end acceptance:** test with multiple real database connections and simultaneous API/worker processes, full staging storefront/mobile wrappers, real email and Flutterwave test transactions. Exercise restart recovery and restore backups. Current automated integration tests use PGlite's PostgreSQL engine with serialized test transactions, so they do not prove native multi-connection race behavior.
7. **P0 — controlled live cutover:** temporarily stop new orders in Base44, settle/reconcile outstanding payments and active deliveries, take a final export and asset copy, import into a fresh verified target, compare records/totals, deploy the integrated frontend and switch the domain/API callbacks. Define an operator-owned rollback window before reopening orders. Avoid two independently writable stores. Once new orders enter PostgreSQL, rollback requires payment/order reconciliation rather than pointing DNS back blindly. Keep Base44/export backups until reconciliation and retention requirements are satisfied.

## Validation and unresolved blockers

The backend passes syntax checks and 18 tests, including real HTTP auth/ownership/checkout/payment/signature/queue scenarios and staging all 4,588 source records without creating jobs or users. Dependency audit results are recorded separately in `docs/VALIDATION.md`.

Still required outside this package: native PostgreSQL and concurrency acceptance, production hosting/domain decisions, SMTP and Flutterwave configuration, current provider webhook mode confirmation, frontend integration, source data conflict resolution, asset migration, customer re-enrollment, real end-to-end test payments and backup restore testing. No current production credentials were supplied or used.

This is a maintainable independent backend implementation with explicit migration controls. The live store is not yet migrated and the presence of an API route is not a substitute for verified frontend/provider operation.
