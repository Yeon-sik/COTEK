#!/usr/bin/env bash
set -euo pipefail

sdk=$(xcrun --sdk iphonesimulator --show-sdk-version)
matching_phone() {
  xcrun simctl list runtimes -j | python3 -c '
import json
import sys

def major_minor(version):
    return tuple(map(int, (version.split(".") + ["0"])[:2]))

sdk = major_minor(sys.argv[1])
runtimes = json.load(sys.stdin)["runtimes"]
phones = [
    (runtime, device)
    for runtime in runtimes
    if ".iOS-27-" in runtime["identifier"]
    and runtime["isAvailable"]
    and major_minor(runtime["version"]) == sdk
    for device in runtime.get("supportedDeviceTypes", [])
    if device["name"].startswith("iPhone")
]
if not phones:
    sys.exit(f"No available iPhone runtime matching the selected iOS SDK {sys.argv[1]}")

def preference(pair):
    runtime, device = pair
    name = device["name"]
    return (name in ("iPhone 17 Pro", "iPhone 18 Pro"), "Duo" not in name,
            tuple(map(int, runtime["version"].split("."))), name)

runtime, device = max(phones, key=preference)
print(runtime["identifier"], device["identifier"])' "$sdk"
}

if ! pair=$(matching_phone); then
  if [[ ${GITHUB_ACTIONS:-} != true ]]; then exit 1; fi
  runtime_download=$(mktemp -d "$RUNNER_TEMP/cotek-runtime.XXXXXX")
  xcodebuild -downloadPlatform iOS -buildVersion "$sdk" -exportPath "$runtime_download"
  shopt -s nullglob
  images=("$runtime_download"/*.dmg "$runtime_download"/*.exportedBundle)
  [[ ${#images[@]} == 1 ]]
  xcodebuild -importPlatform "${images[0]}"
  pair=$(matching_phone)
fi
read -r runtime model <<< "$pair"
echo "Testing on $runtime with $model"
device=$(xcrun simctl create "Personal OS smoke $$" "$model" "$runtime")
fixture_dir=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/personal-os-fixture.XXXXXX")
cleanup() {
  if [[ -f "$fixture_dir/pid" ]]; then kill "$(cat "$fixture_dir/pid")" 2>/dev/null || true; fi
  rm -f "$fixture_dir/ca.key" "$fixture_dir/leaf.key"
  xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
  xcrun simctl delete "$device"
}
trap cleanup EXIT
xcrun simctl bootstatus "$device" -b
if [[ ${SOMA_SIMULATOR_ONLY:-0} == 1 ]]; then
  appearance=light
  if [[ "$EDITION" == personal ]]; then appearance=dark; fi
  xcrun simctl ui "$device" appearance "$appearance"
fi
app=${IOS_SMOKE_APP:-}
if [[ -z "$app" ]]; then app=$(bash scripts/ios-simulator-archive.sh); fi
codesign --verify "$app"
test -s "$app/Metadata.appintents/extract.actionsdata"
python3 - "$app/Info.plist" <<'PY'
import plistlib, sys
with open(sys.argv[1], "rb") as plist:
    info = plistlib.load(plist)
assert info["UIApplicationSceneManifest"]["UISceneConfigurations"]["UIWindowSceneSessionRoleApplication"][0]["UISceneDelegateClassName"] == "TaoSceneDelegate"
items = info["UIApplicationShortcutItems"]
assert {item["UIApplicationShortcutItemType"] for item in items} >= {
    "com.yeonsik.note.quick-capture", "com.yeonsik.note.today-records",
}
PY
xcrun simctl install "$device" "$app"
xcrun simctl launch "$device" com.yeonsik.note
xcrun simctl terminate "$device" com.yeonsik.note
suite=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/personal-os-smoke.XXXXXX")
cp -R scripts/ios-smoke/. "$suite"
(cd "$suite" && xcodegen generate)
if [[ ${SOMA_SIMULATOR_ONLY:-0} == 1 ]]; then
  bash scripts/ios-smoke/web-tests.sh "$device" "$app" "$suite"
  exit 0
fi
ui_test() {
  xcodebuild test -project "$suite/PersonalOSSmoke.xcodeproj" -scheme PersonalOSSmoke \
    -destination "platform=iOS Simulator,id=$device" -parallel-testing-enabled NO "$@"
}
verify_records() {
  local container
  container=$(xcrun simctl get_app_container "$device" com.yeonsik.note data)
  python3 scripts/ios-smoke/verify-storage.py "$container"
}
# Public has its own bundle and no personal connection fixtures.
if [[ -f .cotek-public-stage ]]; then
  ui_test -only-testing:SmokeTests/CaptureTests/testSaveTerminateAndReopen -resultBundlePath "$suite/result.xcresult"
  before_reinstall=$(verify_records)
  xcrun simctl install "$device" "$app"
  after_reinstall=$(verify_records)
  [[ "$before_reinstall" == "$after_reinstall" ]]
  bash scripts/ios-smoke/web-tests.sh "$device" "$app" "$suite"
  exit 0
fi
# Keep independent results when one UI assertion fails. Each destructive reset
# is limited to the simulator created by this script.
set +e
ui_test -skip-testing:SmokeTests/IntegrationTests -skip-testing:SmokeTests/NotificationPermissionTests -resultBundlePath "$suite/result.xcresult"
ui_status=$?
# AppIntentsTesting is a separate bundle so an Xcode/simulator-runtime mismatch
# (the framework's private symbols are missing from the runtime) cannot hide the
# other UI results. Preserve the exit code even when no tests could run.
intent_log="$suite/intents.log"
xcodebuild test -project "$suite/PersonalOSSmoke.xcodeproj" -scheme AppIntentSmoke   -destination "platform=iOS Simulator,id=$device" -parallel-testing-enabled NO   -resultBundlePath "$suite/intents.xcresult" 2>&1 | tee "$intent_log"
intent_status=${PIPESTATUS[0]}
(
  set -e
  before_reinstall=$(verify_records)
  xcrun simctl install "$device" "$app"
  xcrun simctl launch "$device" com.yeonsik.note
  xcrun simctl terminate "$device" com.yeonsik.note
  after_reinstall=$(verify_records)
  [[ "$before_reinstall" == "$after_reinstall" ]]
  echo "Verified the native memo, task and device identity after termination and an in-place reinstall."
)
restore_status=$?
bash scripts/ios-smoke/web-tests.sh "$device" "$app" "$suite"
web_status=$?
(
  set -e
  xcrun simctl uninstall "$device" com.yeonsik.note
  xcrun simctl install "$device" "$app"
  bash scripts/ios-smoke-fixtures/start.sh "$device" "$fixture_dir"
  ui_test -only-testing:SmokeTests/IntegrationTests -resultBundlePath "$suite/integration.xcresult"
  node scripts/ios-smoke-fixtures/verify.mjs "$fixture_dir/evidence.json"
)
integration_status=$?
set -e
node "$suite/report-results.mjs" "$suite" "$ui_status" "$intent_status" "$restore_status" "$web_status" "$integration_status"
