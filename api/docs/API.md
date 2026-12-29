# API contract

All amounts displayed to the client are naira; `*_minor` fields are integer kobo. Send JSON except for uploads. Authentication is `Authorization: Bearer <access_token>`; sessions last seven days and are revoked by logout, password reset or admin access changes. Persist tokens only through an appropriately secured frontend/native credential strategy. Errors include `error` and `request_id`; use that ID when reporting a problem.

## Accounts

| Method    | Route                           | Input / result                                                                                             |
| --------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| POST      | `/api/auth/register`            | `{email,password,full_name,phone?}`; customer role only; verification email queued                         |
| GET       | `/api/auth/firebase/config`     | Returns the public Firebase web-app configuration, or `null` when Firebase Auth is not configured          |
| POST      | `/api/auth/firebase`            | `{id_token}`; verifies a Firebase Google ID token, creates or links a verified account, returns a session  |
| POST      | `/api/auth/verify-email`        | `{token}`; consumes one-hour verification token                                                            |
| POST      | `/api/auth/resend-verification` | `{email}`; generic acknowledgement                                                                         |
| POST      | `/api/auth/login`               | `{email,password}`; returns `access_token`, `expires_in`, `user`                                           |
| POST      | `/api/auth/forgot-password`     | `{email}`; generic acknowledgement                                                                         |
| POST      | `/api/auth/reset-password`      | `{token,password}`; consumes token and revokes sessions                                                    |
| GET/PATCH | `/api/auth/me`                  | Read profile / update `{full_name?,phone?}`                                                                |
| DELETE    | `/api/auth/me`                  | Disable own non-admin account and revoke sessions; financial history retained                              |
| POST      | `/api/auth/logout`              | Revoke current session                                                                                     |
| GET       | `/api/admin/users`              | Admin user list; no password hashes                                                                        |
| PATCH     | `/api/admin/users/:id`          | Admin `{role?,disabled?}`; revokes target sessions; cannot alter own admin access                          |
| POST      | `/api/admin/invite`             | Admin `{email,role,full_name}`; roles customer/restaurant/rider/admin; reset link queued for a new account |

Passwords: 8–128 characters for customers, 16+ for CLI-created owner. Registration and password-reset acknowledgements do not disclose whether an address has an account. Set up the API behind TLS. The built-in rate limits are per process; enforce a shared edge limit across replicas.

Google sign-in requires Firebase Authentication with the Google provider enabled. Configure the public Firebase web-app settings and Firebase Admin credentials in the API environment. Only Firebase tokens issued for the configured project with Google as the provider and a verified email are accepted. An existing account with the same verified email is linked to that Firebase UID without changing its role or password; a new account is created as a customer. Firebase Admin uses `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` when both are set, or Application Default Credentials otherwise.

## Entities and catalog

`GET /api/entities/:type?q={...}&sort=-created_date&limit=50&offset=0` returns an array. Maximum page size is 200. Filters are flat equality only and accepted field names are validated. Always paginate dashboards rather than assuming a single call returns all records. Public restaurants additionally have `GET /api/public/restaurants` (200-row cap).

`POST /api/entities/:type`, `PATCH /api/entities/:type/:id`, and `DELETE /api/entities/:type/:id` use the original fields in `schemas/entities.json`. Metadata IDs/timestamps are server controlled. Unknown or mistyped fields fail validation. Imported records retain source metadata. No arbitrary SQL filters, service-role browser API or user-selected identity is accepted.

| Entity group                         | Access and behavior                                                                                                                                                                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Restaurant, MenuCategory, MenuItem   | Public approved catalog; unavailable items/disabled categories hidden from customers. Owner can view own catalog and maintain menu/profile. Approval and ratings are server/admin controlled. Category and restaurant identity must agree. |
| Drink, PromoBanner, PlatformSettings | Available drinks/active banners/settings public; admin writes.                                                                                                                                                                             |
| PromoCode                            | Admin management only. Public promotions include active, visible, non-personalized codes. Hidden codes are omitted from public listings but remain redeemable by anyone who knows the code; personalized codes remain restricted to their assigned user. Existing records without `is_visible` remain visible. |
| Chef                                 | Approved profiles public; owner submits a profile; admin approval.                                                                                                                                                                         |
| ChefBooking                          | Customer request with identity, chef availability and pending state enforced; admin management. No booking payment processing.                                                                                                             |
| SavedAddress, AbandonedCart          | Owner-scoped maintenance.                                                                                                                                                                                                                  |
| CustomerSupport, RiderComplaint      | Customer/rider submits; admin manages response and status.                                                                                                                                                                                 |
| Review, RiderRating                  | Ratings require a delivered order; one per matched order. Server updates aggregates.                                                                                                                                                       |
| ChatMessage                          | Customer can read own conversation and add a customer message. Chat ID is forced to `customer:<user.id>`. Admin can read/reply; customers cannot forge staff/AI messages or edit messages.                                                 |
| Notification                         | Owner read; use dedicated read endpoint to acknowledge. Server creates notifications.                                                                                                                                                      |
| Message                              | Restaurant-specific staff messages visible to restaurant owner; admin writes.                                                                                                                                                              |
| Rider                                | Own rider profile read; admin creates/maintains active profiles. Dedicated availability endpoint for rider.                                                                                                                                |
| User                                 | Admin list only; dedicated auth/admin routes for mutations.                                                                                                                                                                                |
| Order, DrinkOrder                    | Generic CRUD disabled for everyone, including admins. Dedicated transactional order routes required.                                                                                                                                       |

Restaurant, category, chef and rider deletion is blocked: archive/deactivate instead, preserving historical references. Menu items and appropriate standalone records can be deleted by their owner/admin. External image URLs remain possible for catalog fields; migrate them before leaving Base44 and upload new images through the new upload API.

`POST /api/uploads`: authenticated multipart field `file`, maximum 8 MiB input; returns `{id,file_url}`. Images are decoded, stripped of metadata, limited to 30 million pixels, resized to at most 2000×2000 and encoded as WebP. SVG/HTML is not served as an uploaded document. `/media/:filename` serves resulting public catalog images. Do not use this endpoint for private identity or payment documents.

## Checkout and payment

1. Send `POST /api/checkout/quote` or `POST /api/checkouts` with:

```json
{
  "items": [{ "item_id": "catalog-id", "quantity": 2 }],
  "drinks": [{ "drink_id": "drink-id", "quantity": 1 }],
  "delivery_address": "Customer address",
  "delivery_area": "Mabera",
  "customer_phone": "Customer phone",
  "notes": "Optional instructions",
  "promo_code": "OPTIONAL"
}
```

Checkout creation requires an `Idempotency-Key` header (8–100 characters). Generate a new key for a changed cart; reuse the same key only when retrying the same request. The quote is a preview; checkout creation reprices. Quantity limits are 1–100 per line. The server loads current item prices, restaurant eligibility, delivery fee and service fee settings and promo validity. A promo is reserved for 30 minutes and consumed at payment finalization. A confirmed late payment is recorded even after expiry; a late promo can exceed a previously exhausted quota and needs reconciliation rather than discarding a paid order.

2. The customer can choose either Flutterwave Inline or the hosted checkout page. Inline uses the authenticated `POST /api/payments/inline` with `{checkout_id}`; it returns the server-calculated amount, currency, customer details, checkout reference and public key. The frontend opens `https://checkout.flutterwave.com/v3.js` and sends the callback transaction ID to `POST /api/payments/verify`. The callback is not proof of payment: the API verifies it with Flutterwave and checks the checkout reference, currency, exact amount and customer email before finalizing. If Flutterwave has not confirmed the transaction yet, verification returns `{success:false,status:"pending"}`; it does not record a payment or create orders. Hosted checkout remains available through `POST /api/payments/initiate`; it creates a Flutterwave Standard v3 link and returns `redirect_url`. Both flows use the same checkout payment-attempt record, so a checkout cannot be started in both flows or charged twice by switching methods after an attempt begins. Inline setup can be launched only once per checkout; if the request is repeated, check payment status instead of opening another payment window. Hosted retries reuse the existing link.

   For NGN checkouts, Inline and hosted checkout request card, USSD, bank transfer, pay with bank, internet banking, NQR, eNaira and OPay (`payment_options: "card, ussd, banktransfer, account, internetbanking, nqr, enaira, opay"`). Flutterwave filters methods that are unavailable for the currency, merchant account or customer. To use per-payment `payment_options`, disable **Enable Dashboard Payment Options** in Flutterwave account settings. Some bank-transfer flows may open a banking app outside the FoodaNaija screen.
3. Flutterwave returns to `/OrderConfirmation?checkout_id=...`. The client calls the public `POST /api/payments/return` with `{checkout_id}` so a return in an external browser can confirm payment without the app's login session. The checkout ID is a random UUID and acts as a return capability; the endpoint returns only `paid` or `pending`, never order details. The API independently verifies with Flutterwave by the saved checkout reference, then checks transaction reference, currency, exact amount and customer email before finalizing. Authenticated clients can also use `POST /api/payments/verify` with `{checkout_id}`. Do not send `ordersData`, prices or a claimed success status. Payment and food/drink orders commit in one transaction; replay returns the existing orders.
4. `GET /api/checkouts/:id` and `GET /api/orders` recover state after a refresh. Webhooks and the worker recover missed redirects.

Set `FLW_PUBLIC_KEY` and `FLW_SECRET_KEY` to matching Flutterwave test keys in test mode or matching live keys in production. The API returns only the public key to the authenticated Inline setup endpoint; never expose `FLW_SECRET_KEY` to the browser. Set `FLUTTERWAVE_WEBHOOK_SECRET` to the webhook secret hash configured in the Flutterwave dashboard. Restart the app and worker after changing environment variables, and apply `api/sql/009_inline_payment_method.sql` before deploying the Inline flow.

If local SMTP is not configured, email verification can be skipped for development only by setting `DEV_SKIP_EMAIL_VERIFICATION=true` in the root `.env`. This flag is honored only when `NODE_ENV=development`; leave it unset or `false` elsewhere. Restart the dev server after changing it.

Configure Flutterwave's webhook URL as `https://YOUR_DOMAIN/api/webhooks/flutterwave` and set the dashboard's secret hash to the same value as `FLUTTERWAVE_WEBHOOK_SECRET`. The handler validates Flutterwave's `verif-hash` header, persists/deduplicates the event and queues independent transaction verification before acknowledging. Payment mismatch cases remain unfulfilled for review. Test bank transfer, card, USSD, redirect recovery and webhook verification with Flutterwave test credentials before switching to live credentials.

## Orders, riders and notification state

| Method / route                             | Contract                                                                                                                                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET `/api/orders?limit=50&offset=0`        | Admin: all; customer: own; restaurant: owned restaurant orders; rider: assigned orders                                                                                                     |
| GET `/api/orders/:id`                      | Same ownership checks                                                                                                                                                                      |
| POST `/api/orders/:id/status`              | `{status:"accepted"}` or `declined` for owner/admin; `cancelled` by customer/admin only while pending. Accepted orders must be paid. Admin can mark accepted DrinkOrder `delivered`.       |
| POST `/api/orders/:id/assign`              | Owner/admin requests auto-assignment; admin can specify `{rider_id}`. Locks order and available rider; replay safe. No available rider returns `{success:false}` and automatic jobs retry. |
| POST `/api/orders/:id/delivery`            | Assigned rider/admin `{delivery_status}`; assigned → picked_up → on_the_way → delivered only. Final transition releases rider and increments count once.                                   |
| PATCH `/api/rider/availability`            | `{is_available}` for own active profile; cannot become available while assigned                                                                                                            |
| POST `/api/notifications/:id/read`         | Mark own notification read                                                                                                                                                                 |
| GET `/api/admin/operations`                | Job state counts and refund-review orders                                                                                                                                                  |
| POST `/api/admin/jobs/:id/retry`           | Reset dead job for retry                                                                                                                                                                   |
| POST `/api/admin/orders/:id/refund-record` | `{external_reference,amount}` after externally completed full refund on cancelled/declined order. Records evidence only; no money moves.                                                   |

Cash checkout is intentionally not offered. The source references card/transfer/USSD options, which should be selected through the configured Flutterwave checkout. No transaction may be marked paid through generic entity writes. Partial refunds and a provider refund initiation workflow need separate implementation and accounting tests.

## Functions and AI

`POST /api/functions/:name` retains explicit migration entry points. `getMyOrders`, `getPublicRestaurants`, `verifyPayment` and `assignRiderToOrder` are implemented with new authorization. Notifications/campaigns/reconciliation are admin-only queued jobs; use the new payload names in the migration brief. `initiateFlutterwavePayment` and `aiChatResponse` intentionally return a direction to the dedicated endpoints; their unsafe/obsolete payloads are not accepted silently.

`POST /api/chat/ai` accepts `{customer_message}`. It derives identity/chat ID from the session, limits the message, respects a prior staff reply, and uses an optional OpenAI key. It provides text support against a bounded current menu; it does not execute orders or payments. Human takeover remains in force after a staff reply for that account conversation. Dedicated multi-session chat/takeover controls, AI-generated cart suggestions, voice-order extraction and marketing image/text generation are not implemented.

Provider references checked during implementation: [Flutterwave Inline](https://developer.flutterwave.com/docs/collections-inflow/inline), [payment methods](https://developer.flutterwave.com/docs/collections-inflow/payment-methods), [hosted checkout](https://developer.flutterwave.com/docs/collections-inflow/flutterwave-standard), [transaction verification](https://developer.flutterwave.com/docs/transaction-verification), and [webhooks](https://developer.flutterwave.com/docs/webhooks).
