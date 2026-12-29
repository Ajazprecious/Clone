> Historical checklist from the backend-only delivery. The frontend is now wired in this combined package; see ../../docs/INTEGRATION-STATUS.md and the root README for current status.

# Frontend integration work — no automatic cutover

The original export remains unchanged. Copy `client/api.js` into a development copy of the original Vite app and build against the replacement API in staging. A single endpoint URL change cannot migrate this app because its browser currently owns security-sensitive mutations.

## Highest-priority changes

1. Replace `src/api/base44Client.js` and direct SDK imports in `src/lib/AuthContext.jsx`. Remove Base44 public-settings and platform-auth network probes, and derive account state from the new `/api/auth/me`. Do not keep Base44 access tokens or pass them to the independent API. Replace the Base44 Vite plugin in `vite.config.js` with normal `@vitejs/plugin-react`; remove both Base44 packages only after a full source search is clean.
2. Rewrite `src/pages/Login.jsx`: map email/password registration/login to the new API; add full name/phone, link-based VerifyEmail and ResetPassword pages. Google sign-in is implemented with Firebase Authentication; configure its public web-app settings and server-side Admin credentials as described in the root README. Old Base44 passwords/sessions cannot be imported. `OAuthConsent.jsx` is a Base44 platform/MCP-consent flow, not Google login for this backend; remove its route from the independent build.
3. The independent checkout sends item IDs/quantities and address, creates an idempotent server checkout, and calls `payments.initiate`. The API creates a Flutterwave Standard v3 hosted payment link using the server amount/reference; the browser redirects directly to Flutterwave. For NGN, requested methods include card, USSD, bank transfer, pay with bank, internet banking, NQR, eNaira, and OPay. Never send client-controlled prices or make browser-controlled order/paid-state writes.
4. The independent `OrderConfirmation.jsx` verifies by the app checkout ID. The backend verifies the v3 transaction by checkout reference or transaction ID before creating orders; delayed confirmation is polled. Do not render success solely from redirect parameters.
5. Change all order list calls to `/api/orders` or the dedicated `getMyOrders`; page through results. Replace `Order.update` in `DashboardOrders.jsx`, `SuperAdminOrders.jsx`, `OrderHistory.jsx`, `RiderDashboard.jsx`, `RiderDelivery.jsx` and `SuperAdminCancelledOrders.jsx` with the matching state-transition/assignment/refund-record endpoint. Rider dashboard cannot claim arbitrary accepted orders or create an active rider profile for itself. Admin must provision the rider profile first.
6. Change catalog/user/support/address/menu calls to scoped entity methods. Entity lists are paginated. Handle 401, 403, 409 and 422 distinctly. Restaurant deletes and destructive cascade deletes become deactivation/archive controls. Map admin invitations to `/api/admin/invite` and role updates to `/api/admin/users/:id`. Replace `User.delete` account closure with the dedicated authenticated DELETE route.
7. Replace `Core.UploadFile` with `api.upload(file)` and ensure all returned `file_url` values point to durable independent storage. Replace Notification updates with `POST /api/notifications/:id/read`.
8. Replace Base44 LLM calls: LiveChat should create its customer message through the scoped entity API, then call `/api/chat/ai`; the backend persists the AI reply, so remove the browser attempt to create an `ai` sender message. VoiceOrderModal and SuperAdminPromoBanners need separate implementations or an explicit unavailable state. Do not run general paid LLM prompts directly from the browser with a provider key. Chat IDs are derived server-side; do not reuse the legacy arbitrary chat ID as authorization.
9. Replace `src/lib/notifyCustomer.js` client calls with server order transitions (which emit authoritative jobs). Promotions should be server configured/admin initiated. Remove Base44 analytics in `NavigationTracker.jsx`, platform environment/token ingestion in `app-params.js`, and unused `src/api/entities.js`/`integrations.js` service exports.

## Minimal API module usage

```js
import { createFoodaClient } from './api';
let accessToken = null; // Integrate an appropriate credential/session store.
const api = createFoodaClient(import.meta.env.VITE_API_URL, () => accessToken);
const login = await api.auth.login(email, password);
accessToken = login.access_token;
const checkout = await api.checkout.create(cartPayload, crypto.randomUUID());
const paymentMethod = await encryptCardInBrowser(cardDetails);
const payment = await api.payments.initiate(checkout.id, paymentMethod);
window.location.assign(payment.redirect_url);
// On return: await api.payments.verifyCheckout(checkout.id).
```

The module returns API response bodies directly, unlike `base44.functions.invoke()` which wraps results in `.data`. Update destructuring accordingly. The migration is intentionally not hidden behind a permissive Base44-shaped proxy.

## Acceptance scenarios before production

Run on native PostgreSQL with a staging copy of the corrected export. Validate ordinary customer registration, email receipt, verification, reset, admin login, restaurant ownership, menu edits/uploads, drink orders, per-restaurant service/delivery fees, far delivery areas, promo reservation expiry, cross-account restrictions, duplicate checkout clicks, declined and cancelled orders, external refund records, and rider availability/delivery completion.

Run Flutterwave test payments with successful redirects, missing redirects, replayed webhooks, failed payments, mismatched amounts/currencies/emails, and two simultaneous verification requests. Run two simultaneous rider assignment requests with one available rider; prove only one succeeds. Test API and worker restarts, dead-letter retry, SMTP failure, uploaded-media persistence, full database/media restore and app refresh recovery.

Check the website plus existing Android/iOS wrappers against the new origin, CSP, CORS, external payment callbacks, image URLs, sign-in and notification permissions. Native push subscriptions tied to Base44 cannot simply be retained. PWA/native packaging is outside this backend delivery.
