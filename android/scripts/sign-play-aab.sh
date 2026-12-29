#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "Usage: bash scripts/sign-play-aab.sh <unsigned.aab> [signed.aab]" >&2
  exit 2
fi

unsigned_aab=$1
signed_aab=${2:-"${unsigned_aab%.aab}-signed.aab"}
keystore=${FOODANAIJA_UPLOAD_KEYSTORE:-"$HOME/foodanaija-play-key/foodanaija-upload.jks"}
key_alias=${FOODANAIJA_UPLOAD_ALIAS:-upload}

if [[ ! -f "$unsigned_aab" ]]; then
  echo "AAB not found: $unsigned_aab" >&2
  exit 1
fi
if [[ ! -f "$keystore" ]]; then
  echo "Upload keystore not found: $keystore" >&2
  exit 1
fi
if [[ "$unsigned_aab" == "$signed_aab" ]]; then
  echo "The signed output must be a different file from the unsigned input." >&2
  exit 1
fi

jarsigner \
  -keystore "$keystore" \
  -signedjar "$signed_aab" \
  -sigalg SHA256withRSA \
  -digestalg SHA-256 \
  "$unsigned_aab" \
  "$key_alias"

jarsigner -verify "$signed_aab"
echo "Signed bundle ready: $signed_aab"
