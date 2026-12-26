#!/usr/bin/env bash
set -euo pipefail
device=${1:?simulator UUID required}
scratch=${2:?temporary directory required}
test -d "$scratch"
umask 077
# Trust the ephemeral test CA only in the disposable simulator. Do not change
# ATS, the runner's Keychain, DNS or any service's real hostname.
bash scripts/ios-smoke-fixtures/localhost-certificate.sh "$scratch"
xcrun simctl keychain "$device" add-root-cert "$scratch/ca.pem"
npm ci --prefix scripts/ios-smoke-fixtures --ignore-scripts --no-audit --no-fund
node scripts/ios-smoke-fixtures/server.mjs "$scratch" > "$scratch/service.log" 2>&1 &
pid=$!
echo "$pid" > "$scratch/pid"
for _ in {1..30}; do
  kill -0 "$pid" || { cat "$scratch/service.log"; exit 1; }
  if curl -fsS --cacert "$scratch/ca.pem" https://127.0.0.1:17683/ready >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -fsS --cacert "$scratch/ca.pem" https://127.0.0.1:17683/ready

# The caller installs the same archive into a clean application container
# after the offline persistence tests. Use the normal runtime config loader.
xcrun simctl launch "$device" com.yeonsik.note
container=$(xcrun simctl get_app_container "$device" com.yeonsik.note data)
checkpoint=""
for _ in {1..35}; do
  checkpoint=$(find "$container" -type f -name snapshot-v2.json -print -quit)
  [[ -n "$checkpoint" ]] && break
  sleep 1
done
[[ -n "$checkpoint" ]] || { echo "No native checkpoint appeared in the isolated simulator app" >&2; exit 1; }
xcrun simctl terminate "$device" com.yeonsik.note
cat > "$(dirname "$checkpoint")/yeonsik-note.env" <<'EOF'
SUPABASE_URL=https://127.0.0.1:17683
SUPABASE_ANON_KEY=local-ios-fixture
EOF
