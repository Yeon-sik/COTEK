#!/usr/bin/env bash
set -euo pipefail
[[ $(adb shell getprop ro.kernel.qemu | tr -d '\r') == 1 ]] || { echo "A test emulator is required"; exit 1; }
abi=$(adb shell getprop ro.product.cpu.abi | tr -d '\r')
case $abi in
  x86_64) target=x86_64 ;;
  arm64-v8a) target=arm64 ;;
  x86) target=x86 ;;
  armeabi-v7a) target=arm ;;
  *) echo "Unsupported emulator ABI"; exit 1 ;;
esac
output=src-tauri/gen/android/app/build/outputs/apk
apk="$output/$target/debug/app-$target-debug.apk"
if [[ ! -f $apk ]]; then apk="$output/universal/debug/app-universal-debug.apk"; fi
[[ -f $apk ]] || { echo "Missing a debug APK for $abi in $output"; exit 1; }
unzip -Z1 "$apk" "lib/$abi/libyeonsik_note_lib.so" >/dev/null
if adb shell pm path com.yeonsik.note | grep -q '^package:'; then
  echo "Use a fresh emulator for the synthetic cold-start records"; exit 1
fi
adb install -r "$apk"
evidence=$(mktemp)
app=com.yeonsik.note
port=
cleanup() {
  if [[ -n $port ]]; then adb forward --remove "tcp:$port" || true; fi
  rm -f "$evidence"
}
trap cleanup EXIT

diagnose() {
  echo "Android smoke diagnostics for $step" >&2
  adb shell pidof "$app" >&2 || true
  adb shell dumpsys webviewupdate >&2 || true
  adb shell cat /proc/net/unix | grep 'webview_devtools_remote' >&2 || true
  adb forward --list >&2 || true
  # Tauri's Rust panic message is reported in the main log before the JNI abort.
  adb logcat -d -b main -t 500 -s RustStdoutStderr RustPanic AndroidRuntime System.err >&2 || true
  adb logcat -d -b crash -t 120 >&2 || true
}

await_webview_socket() {
  local pid socket
  local deadline=$((SECONDS + 15))
  while (( SECONDS < deadline )); do
    pid=$(adb shell pidof -s "$app" | tr -d '\r') || pid=
    if [[ $pid =~ ^[0-9]+$ ]]; then
      socket="webview_devtools_remote_$pid"
      # adb forward can succeed before the device begins listening on this socket.
      if adb shell cat /proc/net/unix | tr -d '\r' | grep -E "[[:space:]]@$socket$" >/dev/null; then
        printf '%s\n' "$socket"
        return
      fi
    fi
    sleep 0.25
  done
  echo "No WebView DevTools socket for $app" >&2
  return 1
}

for step in memo task verify reopen; do
  if [[ $step == reopen ]]; then
    # An in-place update must retain the same records, identity and pending revisions.
    adb install -r "$apk"
  fi
  if ! adb shell am start -W -n "$app/.MainActivity" \
    || ! socket=$(await_webview_socket) \
    || ! port=$(adb forward tcp:0 "localabstract:$socket") \
    || ! node scripts/webview-smoke.mjs "$port" "$step" "$evidence"; then
    diagnose
    exit 1
  fi
  adb shell am force-stop "$app"
  adb forward --remove "tcp:$port"
  port=
done
