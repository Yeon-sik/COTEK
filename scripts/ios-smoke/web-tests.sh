#!/usr/bin/env bash
set -euo pipefail

device=${1:?Expected the isolated simulator UDID}
app=${2:?Expected the archived simulator app}
suite=${3:?Expected the generated smoke project directory}
derived="$suite/web-build"
executable=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Info.plist")
bundle=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")
[[ "$bundle" == com.yeonsik.note && -f "$app/$executable" && "$executable" != */* ]]

# Build the test bundle and let Xcode prepare the simulator XCTest support libraries.
xcodebuild build-for-testing -project "$suite/PersonalOSSmoke.xcodeproj" -scheme ProductWebSmoke \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$derived" \
  "PARITY_PRODUCT_NAME=$executable"
host="$derived/Build/Products/Debug-iphonesimulator/$executable.app"
[[ -d "$host/PlugIns/ProductWebTests.xctest" ]]

# Keep the XCTest plug-in and use the actual Tauri executable, frontend, Info.plist
# and entitlements as the test host. The signed production archive stays untouched.
ditto "$app" "$host"
cmp "$app/$executable" "$host/$executable"
codesign --force --sign - --preserve-metadata=identifier,entitlements,flags "$host"
codesign --verify "$host"
shopt -s nullglob
runs=("$derived"/Build/Products/*.xctestrun)
[[ ${#runs[@]} -eq 1 ]]
if [[ ${SOMA_SIMULATOR_ONLY:-0} == 1 ]]; then
  [[ ${COTEK_SOMA_PROJECT_REF:-} == somaofflinebuildtest && -n ${TAURI_COTEK_SIMULATOR_CA:-} ]]
  LC_ALL=C grep -aFq '127.0.0.1:17685' "$app/$executable"
  result="$suite/soma-result.xcresult"
  status=0
  xcodebuild test-without-building -xctestrun "${runs[0]}" \
    -destination "platform=iOS Simulator,id=$device" -parallel-testing-enabled NO \
    -only-testing:ProductWebTests/ProductFlows/testSomaAccountForms \
    -resultBundlePath "$result" || status=$?
  # New Xcode versions can omit individual test results from stdout. Require
  # a real, non-skipped XCTest pass and only print the fixture's safe labels.
  xcrun xcresulttool get test-results summary --path "$result" > "$suite/soma-summary.json"
  python3 - "$suite/soma-summary.json" <<'PY'
import json, re, sys
with open(sys.argv[1], encoding="utf-8") as stream:
    report = json.load(stream)
for failure in report.get("testFailures", []):
    detail = failure.get("failureText", "")
    labels = re.search(r"phase=soma\w* (?:step=[^\r\n]{1,80}? reason=(?:script error|timeout|native profile or password field)|WebKit code=\d+)", detail)
    if labels:
        print(labels.group())
    elif "main WKWebView" in detail:
        print("SOMA main view did not become ready")
if (report.get("passedTests") != 1 or report.get("failedTests") != 0
        or report.get("skippedTests", 0) != 0 or report.get("totalTestCount") != 1):
    sys.exit("SOMA simulator expected one passing account form test")
print("PASS testSomaAccountForms in the archived application")
PY
  exit "$status"
fi
if [[ -f .cotek-public-stage ]]; then
  xcodebuild test-without-building -xctestrun "${runs[0]}" \
    -destination "platform=iOS Simulator,id=$device" -parallel-testing-enabled NO \
    -only-testing:ProductWebTests/ProductFlows/testMemoAndTaskEditsCompletionAndDeletion \
    -only-testing:ProductWebTests/ProductFlows/testTaskPlanningRecurrenceAndReorder \
    -only-testing:ProductWebTests/ProductFlows/testCalendarHealthAndAppearance \
    -only-testing:ProductWebTests/ProductFlows/testProjectWorkspaceAndWorkstreamEdits \
    -resultBundlePath "$suite/web-result.xcresult"
  exit 0
fi
status=0
xcodebuild test-without-building -xctestrun "${runs[0]}" \
  -destination "platform=iOS Simulator,id=$device" -parallel-testing-enabled NO \
  -skip-testing:ProductWebTests/ProductFlows/testSomaAccountForms \
  -skip-testing:ProductWebTests/ProductFlows/testAccessibilityDynamicTypeResizesHome \
  -skip-testing:ProductWebTests/ProductFlows/testSystemNotificationRequestsAndTaskCompletion \
  -resultBundlePath "$suite/web-result.xcresult" || status=1

if fixture=$(xcrun simctl get_app_container "$device" com.yeonsik.smokehost data); then
  python3 "$suite/verify-vault.py" "$fixture/Documents/Parity Vault" || status=1
else
  status=1
fi

if xcodebuild test -project "$suite/PersonalOSSmoke.xcodeproj" -scheme PersonalOSSmoke \
  -destination "platform=iOS Simulator,id=$device" -parallel-testing-enabled NO \
  -only-testing:SmokeTests/NotificationPermissionTests -resultBundlePath "$suite/permission.xcresult"; then
  xcodebuild test-without-building -xctestrun "${runs[0]}" \
    -destination "platform=iOS Simulator,id=$device" -parallel-testing-enabled NO \
    -only-testing:ProductWebTests/ProductFlows/testSystemNotificationRequestsAndTaskCompletion \
    -resultBundlePath "$suite/notifications.xcresult" || status=1
else
  status=1
fi

xcrun simctl ui "$device" content_size accessibility-large
trap 'xcrun simctl ui "$device" content_size large' EXIT
xcodebuild test-without-building -xctestrun "${runs[0]}" \
  -destination "platform=iOS Simulator,id=$device" -parallel-testing-enabled NO \
  -only-testing:ProductWebTests/ProductFlows/testAccessibilityDynamicTypeResizesHome \
  -resultBundlePath "$suite/accessibility.xcresult" || status=1
exit "$status"
