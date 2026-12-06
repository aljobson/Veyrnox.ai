#!/usr/bin/env bash
# HARD WALL — Veyrnox.ai (this repo, credit-metered AI generation) must
# never mention the sibling Veyrnox wallet product. If a term below shows
# up in the marketing tree or in customer-facing site content, the check
# fails.
#
# Scope of the wall: app/veyrnox/**, top-level app metadata, README.
# The API gateway (app/api/**) and DB code (packages/**) are exempt —
# they're implementation, not customer-facing surface.
#
# Bypass only after a written product decision that the two brands
# converge; then remove terms from BANNED individually with a comment
# explaining why.

set -u

BANNED=(
  'wallet'
  'multichain'
  'on-chain'
  'onchain'
  'payout'
  # 'passkey' was here. Removed 2026-09-23 when Veyrnox.ai shipped passkey
  # sign-in of its own (ADR-0032). It is not wallet vocabulary: it is the
  # standard WebAuthn term, and Apple's own sign-in page offers "Sign in with
  # Passkey". It was added for the wallet's "passkey wallet recovery", and
  # that phrase still trips the 'wallet' term above, so the wall loses no
  # coverage. This is a narrowing, NOT a brand convergence — every other term
  # stands.
  'settle to'
  'get paid on ship'
  'chains routed'
  'chains supported'
  'platform take'
  'ethereum'
  'solana'
  '\bBSC\b'
  'on-chain payouts'
)

SCOPE=(
  'app/veyrnox'
  'app/legal'
  'lib/i18n/legal'
  'lib/i18n/messages'
  'lib/i18n/messages/legal'
  'apps/mobile/src/lib/i18n/messages'
  'app/layout.js'
  'app/sitemap.js'
  'components'
  'public'
  'README.md'
)

fail=0
for term in "${BANNED[@]}"; do
  hits=$(grep -IRniE --exclude-dir=editor-speech "$term" "${SCOPE[@]}" 2>/dev/null || true)
  if [ -n "$hits" ]; then
    echo "HARD WALL breach — banned term matches:"
    echo "$hits"
    fail=1
  fi
done

# The bare name "Veyrnox" is the wallet company. Customer copy says "Veyrnox.ai".
# Flags "Veyrnox" with no ".ai" after it, unless it is part of an identifier
# (VeyrnoxLogo, X-Veyrnox-Signature), a lower-case host or path (veyrnox.ai,
# ai.veyrnox.app), or on a comment line.
BRAND_RE='(^|[^A-Za-z0-9_./@-])Veyrnox(\.([^a]|a[^i]|$)|[^A-Za-z0-9_.]|$)'
BRAND_ALLOW=(
  # The legal entity that operates Veyrnox.ai.
  'Veyrnox Ltd'
  # Catalog model names, owned by model_catalog; these are fallbacks for them.
  "'Veyrnox Music( Pro)?'"
  # Prompt prefix matched by stored drafts and e2e/music-server.spec.mjs.
  'Veyrnox Music lyricist profile'
  # File-format and stored labels read back by the editor, not shown as copy.
  'Veyrnox procedural synthesizer'
  "'Veyrnox sequence'"
  'Veyrnox P3 interchange'
  'Veyrnox 30 fps'
  'Veyrnox local person processing'
  # Wig overlay art: its bytes are hash-pinned in packages/live-edit/wigs.js and
  # rendered into the mobile app's wigAssets.js; the SVG title is never shown.
  'Veyrnox original stylised'
)
allow_re=$(IFS='|'; echo "${BRAND_ALLOW[*]}")
brand_hits=$(grep -IRnE --exclude-dir=editor-speech "$BRAND_RE" "${SCOPE[@]}" 2>/dev/null \
  | grep -vE '^[^:]+:[0-9]+:[[:space:]]*(//|/\*|\*|#)' \
  | grep -vE "$allow_re" || true)
if [ -n "$brand_hits" ]; then
  echo "HARD WALL breach — bare \"Veyrnox\" is the wallet company; write \"Veyrnox.ai\":"
  echo "$brand_hits"
  fail=1
fi

if [ "$fail" -eq 1 ]; then
  echo
  echo "Veyrnox.ai is the AI generation product. Wallet copy belongs in"
  echo "the sibling repo (VEYRNOX/veyrnox). Strip or paraphrase and retry."
  exit 1
fi

echo "HARD WALL clean."
