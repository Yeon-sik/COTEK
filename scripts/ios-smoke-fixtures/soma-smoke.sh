#!/usr/bin/env bash
set -euo pipefail

# Never start the simulator fixture against a configured product target.
[[ ${SOMA_SIMULATOR_ONLY:-} == 1 && ${COTEK_SOMA_PROJECT_REF:-} == somaofflinebuildtest ]]
[[ ${EDITION:-} == personal || ${EDITION:-} == public ]]
[[ $(uname -s) == Darwin ]]
scratch=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/soma-phone.XXXXXX")
cleanup() {
  if [[ -n ${pid:-} ]]; then kill "$pid" 2>/dev/null || true; fi
  rm -f "$scratch/ca.key" "$scratch/leaf.key"
}
trap cleanup EXIT
bash scripts/ios-smoke-fixtures/localhost-certificate.sh "$scratch"
# The simulator binary receives the public test certificate only.
export TAURI_COTEK_SIMULATOR_CA
TAURI_COTEK_SIMULATOR_CA=$(cat "$scratch/ca.pem")
export IOS_SMOKE_APP
IOS_SMOKE_APP=$(bash scripts/ios-simulator-archive.sh)
executable=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$IOS_SMOKE_APP/Info.plist")
node scripts/verify-edition.mjs ios "$EDITION" "$IOS_SMOKE_APP/$executable"
node scripts/ios-smoke-fixtures/soma-server.mjs "$scratch" > "$scratch/service.log" 2>&1 &
pid=$!
fixture() { curl --noproxy '*' -fsS --cacert "$scratch/ca.pem" "https://127.0.0.1:17685/$1" >/dev/null; }
for _ in {1..30}; do
  kill -0 "$pid"
  if fixture ready 2>/dev/null; then break; fi
  sleep 1
done
fixture ready
bash scripts/ios-simulator-smoke.sh
fixture verify
echo "PASS $EDITION local HTTPS contract on the iOS simulator"
