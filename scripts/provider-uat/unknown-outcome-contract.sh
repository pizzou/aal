#!/usr/bin/env bash
set -euo pipefail

# Read-only prerequisite check. Reconciliation requires a separate provider sandbox test.
: "${BASE_URL:?Set BASE_URL}"
: "${ACCESS_TOKEN:?Set ACCESS_TOKEN}"

BASE_URL="${BASE_URL%/}"
health="$(curl --fail-with-body --silent --show-error --max-time 30 \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  "$BASE_URL/api/air-cargo/integration/health")"

if ! jq -e --arg provider "${PROVIDER_CODE:-}" '
  .liveBooking == true and
  (.providers | type == "array") and
  any(.providers[];
    .configured == true and .scheduleSearch == true and .booking == true and
    ($provider == "" or .code == $provider))
' <<<"$health" >/dev/null; then
  echo "No matching configured search and booking provider. Reconciliation remains untested." >&2
  exit 1
fi

echo "A booking provider is configured. Timeout reconciliation still requires provider UAT."
