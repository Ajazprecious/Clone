#!/usr/bin/env bash
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || true)"
if [ -z "$ROOT" ]; then
  echo "Run this script from inside your existing foodanaija Git repository."
  exit 1
fi
cd "$ROOT"

for file in web/src/App.jsx web/src/pages/Home.jsx web/src/App.css web/package.json; do
  if [ ! -f "$file" ]; then
    echo "Expected current FoodaNaija file not found: $file"
    echo "This patch is intended for the existing Ajazprecious/foodanaija repository."
    exit 1
  fi
done

STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p ".landing-backup-$STAMP"
cp web/src/App.jsx web/src/pages/Home.jsx web/src/App.css ".landing-backup-$STAMP/"
echo "Backed up App.jsx, Home.jsx and App.css to .landing-backup-$STAMP/"

cp landing-overlay/components/fooda/*.jsx web/src/components/fooda/
cp landing-overlay/components/fooda/brand.js web/src/components/fooda/brand.js

cat > web/src/pages/Home.jsx <<'EOF'
import React from 'react';
import LandingHome from '@/components/fooda/LandingHome';

export default function Home() {
  return <LandingHome />;
}
EOF

node --input-type=module <<'NODE'
import fs from 'node:fs';

const path = 'web/src/App.jsx';
let source = fs.readFileSync(path, 'utf8');

const publicLandingGuard = `  // Public marketing landing page: do not block it on customer authentication.
  // Authenticated app routes below keep their existing auth checks.
  if (location.pathname === "/" || location.pathname === "/Home") {
    return (
      <Suspense fallback={<RouteFallback />}>
        <Home />
      </Suspense>
    );
  }

`;
if (!source.includes('Public marketing landing page: do not block it on customer authentication.')) {
  const marker = '  // The login screen never needs to wait for the "who is logged in" check';
  if (!source.includes(marker)) throw new Error('Could not find the expected AuthenticatedApp insertion point; no App.jsx routing changes applied.');
  source = source.replace(marker, publicLandingGuard + marker);
}
source = source.replace(
  '<Route path="/" element={<Navigate to="/CustomerHome" replace />} />',
  '<Route path="/" element={<Home />} />'
);
fs.writeFileSync(path, source);
NODE

if ! grep -q 'Fooda landing (brand + motion)' web/src/App.css; then
  printf '\n\n' >> web/src/App.css
  cat landing-overlay/fooda-landing.css >> web/src/App.css
fi

echo
echo "Installing the landing page animation dependency..."
npm --prefix web install framer-motion@^11.16.4

echo
echo "Landing page integration applied. Review the diff before committing:"
git status --short
git diff -- web/src/App.jsx web/src/pages/Home.jsx web/src/App.css web/package.json
