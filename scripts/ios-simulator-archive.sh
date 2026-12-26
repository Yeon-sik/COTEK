#!/usr/bin/env bash
set -euo pipefail

target=aarch64-sim
if [[ $(uname -m) == x86_64 ]]; then target=x86_64; fi
# Xcode's simulator signing supplies the per-app Keychain identity without a developer account.
npm run build:ios -- --debug --target "$target" --archive-only --ci >&2
python3 - <<'PY'
import os, pathlib, plistlib, sys
roots=[pathlib.Path("src-tauri/gen/apple"), pathlib.Path.home()/"Library/Developer/Xcode/DerivedData", pathlib.Path.home()/"Library/Developer/Xcode/Archives"]
for root in roots:
    for path in sorted(root.glob("**/*.xcarchive/Products/Applications/*.app/Info.plist"), key=lambda p: p.stat().st_mtime, reverse=True):
        with path.open("rb") as file:
            info=plistlib.load(file)
        if info.get("CFBundleIdentifier")=="com.yeonsik.note" and "iPhoneSimulator" in info.get("CFBundleSupportedPlatforms", []) and info.get("DTSDKName", "").startswith("iphonesimulator27."):
            print(path.parent.resolve())
            sys.exit(0)
sys.exit("Simulator app missing from the Xcode build")
PY
