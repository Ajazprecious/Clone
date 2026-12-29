# FoodaNaija — independent full-stack application

The existing React/Vite frontend is connected to the Node.js/PostgreSQL backend in this project. The application no longer imports the Base44 SDK, uses its Vite plugin, calls its authentication/entity/functions services, runs its editor/analytics scripts, or loads the old hosted brand images. Your original export and live store were not modified.

## Run locally

Requirements: Node.js 22+ (24 recommended for this package), npm, and PostgreSQL 16+ or Docker.

1. Copy `.env.example` to `.env`. Set a long URL-safe `POSTGRES_PASSWORD` and use the same password in `DATABASE_URL`. Keep secrets out of source control.
2. Run `npm ci`.
3. Run `docker compose up -d db`, or start your own PostgreSQL instance.
4. Run `npm run migrate`.
5. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your terminal environment, then run `npm run admin`. Use at least 16 characters for the owner password. Remove those variables after this command. Existing accounts are not overwritten.
6. Run `npm run dev`. Open **http://localhost:5173**. This starts the website, API and job worker. The website proxies `/api` and `/media` to port 8787.

To preview the frontend without PostgreSQL or the API, run `npm run dev:web` and open **http://localhost:5173**. The public website pages can render, but features that load server data or perform actions—such as login, restaurant/menu data, orders and checkout—require the backend and will not work in frontend-only mode. If you have access to the hosted API, run `npm run dev:web:hosted` instead; it proxies API and media requests to `https://foodanaija.com`, avoiding local database setup and browser CORS restrictions. This uses the hosted service and its real data, so avoid test orders or other write actions.

Configure `SMTP_HOST`, related SMTP settings and `EMAIL_FROM` before ordinary registrations/invitations. New users receive verification links; the website now includes `/VerifyEmail` and `/ResetPassword` pages. Google sign-in uses Firebase Authentication. Enable Google under Firebase Authentication > Sign-in method and add the production domain under Authorized domains. Add the Firebase web app's API key, Auth domain, project ID and app ID to the API environment (`FIREBASE_WEB_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID`). Configure Firebase Admin credentials on the server with a service account's client email/private key, or use Application Default Credentials. Never put Admin credentials in frontend configuration or Git. Run `npm run migrate` to apply pending migrations, including Firebase auth and the database triggers for live updates. Firebase signs in users in the browser; the API verifies Firebase ID tokens with the Admin SDK. A verified Google email creates a customer account or links to an existing account while preserving its role and password.

For a production build, run `npm run build` and `npm start`. Open port 8787: the Node server serves the built website and API together. Run `npm run worker` separately for email, notifications and reconciliation. Put HTTPS in front of the server and set `NODE_ENV=production`, HTTPS `PUBLIC_URL`, the correct `FRONTEND_URL` and exact `CORS_ORIGINS`. Persist uploads and PostgreSQL backups.

## Capacitor mobile apps

The Android package and iOS bundle identifiers are both `com.base69368f4e914ed234d96b991a.app`, matching the supplied native builds. `capacitor.config.json` keeps those store identities and packages the built React app from `web/dist`; it deliberately does not load the website remotely, so the app ships the same frontend build while its API requests go to `https://foodanaija.com`. The production Vite setting is in `web/.env.production`. It contains a public API origin, not a credential.

Install dependencies with `npm ci`. On first setup only, create the native projects with `npx cap add android` and `npx cap add ios`, then run `npm run mobile:sync` to build the web app and copy it into both projects. Open Android in Android Studio (`npx cap open android`) to create a signed Android App Bundle; build and sign iOS with Xcode on macOS (`npx cap open ios`). After web changes, run `npm run mobile:sync` before generating a new store build.

The customer **Promos** tab opens `/Promos`, which lists active restaurant menu deals, linked promotional banners, and public promo codes. Accepting a restaurant item offer adds the menu item with its restaurant ID directly to the existing cart; accepting a promo code saves it for the Checkout quote.

Keep both website origins and Capacitor's local WebView origins in the API's `CORS_ORIGINS` environment variable: `https://foodanaija.com,https://www.foodanaija.com,https://localhost,capacitor://localhost`. Android is explicitly configured to use the `https://localhost` origin; iOS uses `capacitor://localhost`. The deployed API currently returns the expected CORS headers for Android. Keep the API on HTTPS; never put database credentials, signing keys or provider secrets in the mobile bundle. The app talks to the same API and database as the website, not directly to PostgreSQL.

Native Google sign-in uses `@capacitor-firebase/authentication`; web browsers continue to use Firebase's web sign-in. In Firebase Console, enable Google under Authentication > Sign-in method and register the Android app with package name `com.base69368f4e914ed234d96b991a.app`. Add the debug signing certificate fingerprints from `keytool -list -v -alias androiddebugkey -keystore %USERPROFILE%\.android\debug.keystore -storepass android -keypass android`, download the updated `google-services.json`, and place it at `android/app/google-services.json` (it is intentionally git-ignored). For iOS, add the matching Firebase iOS app and `GoogleService-Info.plist` to `ios/App/App/`, then add its `REVERSED_CLIENT_ID` as an Xcode URL scheme. Google sign-in will not complete on a native build until these platform Firebase files and fingerprints are configured.

The Play Console screenshot showed production version code `15` (`2.133512.0`); the generated Android project is set to version code `16` (`2.133513.0`). Release AABs require the Play upload keystore and the `PLAY_UPLOAD_STORE_FILE`, `PLAY_UPLOAD_STORE_PASSWORD`, `PLAY_UPLOAD_KEY_ALIAS`, and `PLAY_UPLOAD_KEY_PASSWORD` environment variables; never commit signing credentials. The supplied IPA reports iOS version `2.121943.3` and build `3`; the generated Xcode project is seeded at `2.133513.0`/build `4`. Verify the latest App Store Connect version/build and increase these values if needed before upload. Preserve the existing store records and signing configuration. The numeric value in the Play Console URL (`4974378193776635655`) is a console app identifier, not the Android package name.

The Android launcher icon resources came from the supplied APK and the iOS icon uses the existing Fooda Naija brand image.

Validate login, registration, catalog/media loading, live updates, and Flutterwave checkout/return on physical devices before store release. Verify safe areas, status bars, and any device-specific styling against the old apps.

## Docker

Copy/configure `.env`, then:

```bash
docker compose build
docker compose up -d db
docker compose run --rm app node api/scripts/migrate.js
docker compose run --rm -e ADMIN_EMAIL -e ADMIN_PASSWORD app node api/scripts/create-admin.js
docker compose up -d app worker
```

The owner command reads those variables from your local environment. The app binds to `127.0.0.1:8787`; use a TLS reverse proxy for public access. The local example environment uses development mode. Set production environment values when deploying publicly.

## What is connected

- Local email/password login, registration, verification, resets, logout and account closure. Browser tabs use separate session tokens so accounts can remain signed in independently; the mobile app keeps its session across app restarts. Server sessions expire after seven days; private dashboard data is not persisted in a shared local-storage query cache.
- Public restaurant/menu/category/catalog reads, admin screens, restaurant setup/settings and menu uploads.
- Checkout sends item IDs and quantities; the server calculates prices, delivery/service fees and promo eligibility. After collecting the customer and delivery details, it redirects directly to Flutterwave Standard hosted checkout with NGN-supported methods, including OPay and NQR. A persistent idempotency key protects checkout retries. Only a transaction ID is sent for server payment verification. Carts are cleared after confirmed payment.
- Customer order history/cancellation, restaurant acceptance/decline, admin assignment/refund evidence, rider availability, atomic self-claim and delivery progression.
- Authenticated order, rider and restaurant/catalog screens receive live updates after PostgreSQL commits changes; the stream carries invalidation notices only, while each screen reloads data through its normal access-controlled API.
- Saved addresses, customer support, reviews/ratings, notifications, broadcasts, chef requests and customer/admin chat. AI text support remains optional through your own configured OpenAI account; when unavailable, customer messages are saved for human support.
- Voice meal suggestions use browser speech support plus the current independent menu. They create a reviewable cart, never a paid order. Promo banners use an independent template builder with no paid AI dependency.
- Existing brand images are included under `web/public/brand` and copied into the production build.

## Included store data and design

The original local package includes all **4,588 exported records**, including **379 historical food/drink orders**, and all **452 referenced images**, stored as 432 original local image files. The original restaurant/product content, categories, reviews, saved addresses, messages, settings, notifications, promotions and rider records are retained. The original storefront layout, styles and brand assets are retained; independent authentication uses the included login/verification screens.

Production startup (`npm start` or the Docker entrypoint) runs database migrations and starts the server without requiring a private snapshot. Local development still uses the snapshot restore workflow. To import historical data explicitly after migrations, keep `store-data/store-snapshot.json` on your own computer and run `npm run restore:store` against the intended database. Restoration is transactional, checks the snapshot checksum and runs once per snapshot. Repeating the same import does not duplicate data or overwrite subsequent edits. No historical import sends email, initiates payment or creates a password/session.

`store-data/original-csv` and `records.original.json` preserve the unmodified source content. The runtime snapshot replaces old hosted image URLs with `/catalog-media/` files. `restore-report.json` documents counts and source gaps. These files contain private customer details: keep the ZIP and deployment image private; `store-data/` is ignored by Git and is never served by the website.

Source gaps are preserved for review: 120 categories and 11 menu items reference missing restaurants, and one booking references a missing chef. Missing-restaurant products are excluded from the public catalog. Two riders had overlapping historical active deliveries; these assignments are retained, new dispatch still prevents double assignment, and riders remain busy until every active delivery is completed. Review these records in staging before cutover.

Imported customer/staff profiles are visible to the administrator but do not grant authentication or staff permissions. Invite and verify each account through independent authentication; review staff roles explicitly. Base44 passwords, active sessions, email-provider secrets and Flutterwave secrets are not present in the export. Configure SMTP and Flutterwave before enabling registrations and live payments. The package reflects the supplied export, not later live-store changes: take and reconcile a final export before switching traffic.

## Verification

```bash
npm run build
npm run check:independence
npm test
npm run test:store
```

The production frontend build passes. The independence scan checks source/configuration and the lockfile for platform SDK imports, hosted URLs, service-role clients and old platform brand assets. Automated PostgreSQL-engine tests and an additional test using the frontend's actual HTTP module exercise the integrated auth/catalog/checkout/payment/rider APIs. The optional private-snapshot test requires `LEGACY_EXPORT_DIR` and was run separately with the original records.

Browser acceptance tests are included: after `npx playwright install chromium`, run `npm run build` and `npm run test:e2e`. They use synthetic accounts and a fake payment provider; no external payment or email is sent. Browser execution could not be completed in the build environment because the browser download returned an invalid archive. Do not interpret build/API tests as proof of complete browser, mobile-wrapper, email or live payment behavior.

The database engine used in automated tests is PGlite with serialized connections. Run native PostgreSQL multi-connection race tests and a real Flutterwave sandbox/SMTP acceptance pass before live cutover. Flutterwave credentials, webhook signature configuration, external refunds, native push and hosting are not automatically configured. Refund controls record an independently completed refund; they do not transfer money. Chef requests do not have an online chef-payment workflow.

Details: [API contract](api/docs/API.md), [migration audit](api/docs/MIGRATION-BRIEF.md), and [integration status](docs/INTEGRATION-STATUS.md). This code is ready for configuration and staging validation; the live store has not been switched.

## Deploy the combined app on Render

Use the `foodanaija-independent` directory, not `foodanaija-backend`:

- Root Directory: `foodanaija-independent`
- Runtime: Docker
- Dockerfile Path: `./Dockerfile`
- Docker Build Context: `.` (relative to Root Directory)
- Docker Command: leave blank (uses `node scripts/start.mjs`)
- Health Check Path: `/health/live`

Set `DATABASE_URL` to your Render Postgres internal URL and place the app and database in the same region. For the current database client, use `DATABASE_SSL=false` for that internal connection. Set `NODE_ENV=production`, `PUBLIC_URL`, `FRONTEND_URL`, and `CORS_ORIGINS` to the appropriate HTTPS site origin. Configure credentials using Render environment settings, never committed files. npm commands accept a missing local .env and use the supplied environment.

The image intentionally excludes `store-data`. A new database has no historical restaurants or orders until you import them; an existing database is not cleared by startup.

### Import the private snapshot from your computer

Keep the snapshot at `store-data/store-snapshot.json` in your local application directory. Use the Render database's **external** URL from your computer with TLS enabled. Back up your local .env and avoid accidentally targeting your local database. In PowerShell, from `foodanaija-independent`:

```powershell
$databaseSecret = Read-Host "Paste Render external PostgreSQL URL with sslmode=require" -AsSecureString
$env:DATABASE_URL = [System.Net.NetworkCredential]::new("", $databaseSecret).Password
$env:DATABASE_SSL = "true"
try {
    npm.cmd run migrate
    if ($LASTEXITCODE -ne 0) { throw "Migration failed; import stopped" }
    npm.cmd run restore:store
    if ($LASTEXITCODE -ne 0) { throw "Snapshot import failed" }
} finally {
    Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:DATABASE_SSL -ErrorAction SilentlyContinue
    Remove-Variable databaseSecret -ErrorAction SilentlyContinue
}
```

The URL must use TLS (`sslmode=require`); never disable certificate checks to work around a connection error. The snapshot is read locally and records are sent to PostgreSQL, not committed to GitHub. This imports the snapshot, not later changes in your local database or live store. For a complete current database transfer, use a PostgreSQL backup/restore process instead.

Run a separate worker from the same image with Docker Command `node api/src/worker.js` and the required database/provider/email variables. Configure Flutterwave's webhook as `https://YOUR-SERVICE.onrender.com/api/webhooks/flutterwave`. Webhook verification jobs and queued email need the worker. Preserve `UPLOAD_DIR` on persistent storage or integrate external media storage before relying on new uploads. Verify sandbox payments, email, account access, and media before switching live traffic.

## Flutterwave hosted checkout

After collecting customer and delivery details, FoodaNaija creates a Flutterwave Standard hosted checkout link with the v3 `POST /payments` endpoint and immediately redirects the customer to it. For NGN, the request allows card, USSD, bank transfer, pay with bank, internet banking, NQR, eNaira, and OPay. Flutterwave displays methods enabled and available for the account and transaction; FoodaNaija does not create or display a temporary virtual account directly.

Set on the web service and worker:

- `FLW_SECRET_KEY`: the Flutterwave v3 test secret key in Test Mode, or the matching live secret key in Live Mode.
- `FLUTTERWAVE_WEBHOOK_SECRET`: the webhook secret hash configured in the Flutterwave dashboard.
- `FRONTEND_URL` to the public HTTPS website origin, plus the correct `PUBLIC_URL` and `CORS_ORIGINS`.

The Flutterwave account must have the requested payment methods enabled. Flutterwave's v3 `payment_options` list uses comma-space separators. Apple Pay is not listed as an available NGN method in Flutterwave's current v3 payment-method documentation, so it is not requested for these NGN checkouts. Configure the webhook URL as `https://YOUR_DOMAIN/api/webhooks/flutterwave`. The handler validates the `verif-hash` header and queues server-side transaction verification. The worker must be running for webhook processing and reconciliation. Deployments must apply all database migrations, including `005_hosted_checkout_method.sql`.

The app stores a payment attempt before requesting the hosted link. If link creation times out, it blocks a blind retry because Flutterwave may have created a link without returning it. Check payment status or resolve that attempt before starting a new payment. Redirects and customer claims are never payment proof: the server verifies the transaction by ID or checkout reference and checks successful status, exact amount, currency, reference and customer identity before creating orders.

This deployment uses Flutterwave Standard v3 hosted checkout, not v4 OAuth/direct-charge APIs. Configure v3 test credentials and complete a test-mode acceptance pass for bank transfer, card, USSD, webhooks and redirects before switching to live credentials. Existing unfinished v4 attempts must be reconciled before deploying the migration; v3 verification cannot verify old v4 `chg_` charge IDs.
