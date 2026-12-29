# FoodaNaija landing page integration overlay

This overlay integrates the landing page from the uploaded Base44-exported React/Vite project into the existing `Ajazprecious/foodanaija` repository under `web/`. It does not deploy anything, change DNS, or modify production data.

## Apply

1. Extract `fooda-landing-integration.zip` into the **root of your existing FoodaNaija Git checkout** (the folder that contains `.git/` and `web/`).
2. Open Git Bash in that repository root.
3. Run:

   ```bash
   bash landing-overlay/apply-fooda-landing.sh
   ```

4. Review the diff and run the frontend build using your repository's normal build command before committing/pushing.

The script backs up the three existing frontend files it modifies into a timestamped `.landing-backup-*` directory, copies the landing page components, switches `/` and `/Home` to the public landing page, and installs `framer-motion` in `web/`. It does not merge or overwrite any backend, authentication, checkout, payment, Android, or database code.

## Routing

Landing page buttons use same-origin paths on `https://foodanaija.com`:
- Order food: `/Onboarding`
- Sign in: `/Login`
- Restaurant signup: `/RestaurantSetup`
- Restaurant dashboard: `/DashboardHome`

The landing page uses the existing local `/brand/4f2459b06a75.jpeg` logo. Restaurant-card imagery has been changed to generic Unsplash food images so this landing component set does not load images from Base44 storage. Social and Google Play links remain external by design.

## Important

- The change is **not live** until you review, commit/push, and deploy the repository through your normal production process.
- The existing `/CustomerHome` route remains unchanged for customers who navigate there directly.
- No Base44 SDK/authentication startup code from the exported landing app is copied into the current app.
- Check the exact links, claims/statistics, imagery, accessibility and build output before deployment.
