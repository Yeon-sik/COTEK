#!/usr/bin/env bash
set -euo pipefail

pair=$(xcrun simctl list runtimes -j | python3 -c '
import json,re,sys
runtimes=json.load(sys.stdin)["runtimes"]
phones=[(r,d) for r in runtimes if ".iOS-27-" in r["identifier"] and r["isAvailable"] for d in r.get("supportedDeviceTypes",[]) if d["name"].startswith("iPhone")]
if not phones: sys.exit("An installed iOS 27 iPhone simulator is required")
runtime,device=max(phones,key=lambda p:(p[1]["name"] in ("iPhone 17 Pro","iPhone 18 Pro"), "Duo" not in p[1]["name"], tuple(map(int,re.findall(r"\d+",p[0]["version"]))), p[1]["name"]))
print(runtime["identifier"],device["identifier"])')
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
ui_test() {
  xcodebuild test -project "$suite/PersonalOSSmoke.xcodeproj" -scheme PersonalOSSmoke \
    -destination "platform=iOS Simulator,id=$device" -parallel-testing-enabled NO "$@"
}
verify_records() {
  local container
  container=$(xcrun simctl get_app_container "$device" com.yeonsik.note data)
  python3 scripts/ios-smoke/verify-storage.py "$container"
}
# Keep independent results when one UI assertion fails. Each destructive reset
# is limited to the simulator created by this script.
set +e
ui_test -skip-testing:SmokeTests/IntegrationTests -skip-testing:SmokeTests/NotificationPermissionTests -resultBundlePath "$suite/result.xcresult"
ui_status=$?
# AppIntentsTesting is a separate bundle so an Xcode/simulator-runtime mismatch
# (the framework's private symbols are missing from the runtime) cannot hide the
# other UI results. Only that exact load failure is downgraded to a warning.
intent_log="$suite/intents.log"
xcodebuild test -project "$suite/PersonalOSSmoke.xcodeproj" -scheme AppIntentSmoke   -destination "platform=iOS Simulator,id=$device" -parallel-testing-enabled NO   -resultBundlePath "$suite/intents.xcresult" 2>&1 | tee "$intent_log"
intent_status=${PIPESTATUS[0]}
if [[ $intent_status != 0 ]] && grep -q "Symbol not found: .*AppIntentsServices" "$intent_log"; then
  echo "::warning::AppIntentsTesting could not load on this simulator runtime; App Intent entry tests were not executed."
  intent_status=0
fi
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
echo "Exit codes: UIKit=$ui_status intents=$intent_status reinstall=$restore_status WebView=$web_status local-integration=$integration_status"
[[ $ui_status == 0 && $intent_status == 0 && $restore_status == 0 && $web_status == 0 && $integration_status == 0 ]]
