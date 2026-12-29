# Validation record

Validation performed locally on 18 October 2026 using Node.js 24.19.0.

- `npm run check`: all backend, script and test JavaScript passes syntax checks.
- `LEGACY_EXPORT_DIR=<private CSV directory> npm test`: 18 tests pass, including the optional full-snapshot migration test. Ordinary `npm test` omits the snapshot test unless that path is supplied.
- HTTP integration exercises the real Express application against PGlite's PostgreSQL engine: registration, verification, login, reset/revocation, public contact-field projections, unauthorized access, server pricing, idempotency conflicts, amount/currency/customer mismatch rejection, atomic payment replay, food/drink order creation, restaurant acceptance, rider progression, promo capacity, scoped records, signed/replayed webhooks, job retries, imported drink fulfillment and image sanitization/serving.
- Full source snapshot inspection and staging: 4,588 records; IDs/payloads retained; no duplicate IDs; 356 food orders, 23 drink orders; no logins, operational orders or notification jobs are created by the staging test.
- Source-schema comparison: all 22 supplied starter schemas match the original app export.
- Dependency audit: `npm audit --omit=dev` reports zero known production dependency vulnerabilities at validation time. The lockfile is included. This is a point-in-time package advisory check, not a guarantee of security.

No Base44 production API, hosted PostgreSQL database, SMTP server, OpenAI account or Flutterwave account was contacted to execute business operations. No payment was initiated, verified with a live provider, refunded or marked paid in an external system. All automated financial scenarios used a fake provider and synthetic users.

PGlite is PostgreSQL compiled to WebAssembly and uses one connection here; the harness serializes transactions. Native PostgreSQL 16+ migrations, simultaneous connection races, Docker startup, actual provider verification/signatures, email delivery, native wrappers, Google login and disaster recovery remain staging/operator checks. The included constraints and row-lock code require those native concurrency tests before production use.

Existing data blockers are preserved in the migration brief. The imported snapshot has two conflicting active-rider groups; the operational order importer intentionally stops before writing these records. This is expected safety behavior, not a successful live data migration.
