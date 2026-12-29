# FoodaNaija API

This API is now connected to the frontend in `../web`. Use the **root README and root npm commands** to configure, run, build and deploy the combined application.

`docs/API.md` documents the authenticated API; `docs/MIGRATION-BRIEF.md` records the original exported application's audit and data conflicts. `../docs/INTEGRATION-STATUS.md` describes completed frontend work and remaining external configuration.

The API uses PostgreSQL for accounts, sessions, checkout, payments, orders and durable jobs, and indexed JSONB records to preserve original entity data. It has no platform SDK/runtime dependency. External payment, SMTP and optional OpenAI credentials must be supplied through environment variables. Never put server secrets in a `VITE_` variable.
