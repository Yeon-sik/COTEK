// Keep app-specific Android sources outside the ignored Tauri gen directory.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
if (process.argv.includes("--android") || process.env.TAURI_ENV_PLATFORM === "android") {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const android = join(root, "src-tauri/gen/android/app/src/main");
  const manifestPath = join(android, "AndroidManifest.xml");
  if (!existsSync(manifestPath)) throw new Error("Run tauri android init before building Android.");
  const target = join(android, "java/com/yeonsik/note");
  mkdirSync(target, { recursive: true });
  copyFileSync(join(root, "src-tauri/android/DeadlineAlarmPlugin.kt"), join(target, "DeadlineAlarmPlugin.kt"));
  copyFileSync(join(root, "src-tauri/android/KeyboardInsets.kt"), join(target, "KeyboardInsets.kt"));
  const activityFile = join(target, "MainActivity.kt");
  const activity = readFileSync(activityFile, "utf8");
  // Existing generated projects can still contain the old initializer.
  // Tauri already initializes the same NDK context during activity startup.
  let updated = activity.replace(/^[ \t]*CredentialContext\.initialize\(applicationContext\)[ \t]*\r?\n/m, "");
  if (!updated.includes("fitKeyboardInsets()")) {
    updated = updated.replace("super.onCreate(savedInstanceState)", "super.onCreate(savedInstanceState)\n    fitKeyboardInsets()");
    if (!updated.includes("fitKeyboardInsets()")) throw new Error("Review Android activity keyboard insets.");
  }
  if (updated !== activity) writeFileSync(activityFile, updated);
  const originalManifest = readFileSync(manifestPath, "utf8");
  const application = /<application\b[^>]*>/;
  if (!application.test(originalManifest)) throw new Error("Android manifest is missing its application element.");
  const { identifier } = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
  const label = identifier === "com.yeonsik.cotek" ? "COTEK Public" : "COTEK 개인용";
  function updateLabel(tag) {
    const value = 'android:label="' + label + '"';
    const pattern = /\bandroid:label="[^"]*"/;
    return pattern.test(tag) ? tag.replace(pattern, value) : tag.replace(/<\w+/, "$& " + value);
  }
  const manifestActivity = /<activity\b[^>]*android:name="\.MainActivity"[^>]*>/;
  let manifest = originalManifest.replace(application, updateLabel).replace(manifestActivity, updateLabel);
  manifest = manifest.replace(manifestActivity, tag =>
    tag.includes("android:windowSoftInputMode") ? tag : tag.replace(/>$/, ' android:windowSoftInputMode="adjustResize">'));
  if (!manifest.includes("android.permission.SCHEDULE_EXACT_ALARM")) {
    manifest = manifest.replace(/(<manifest\b[^>]*>)/, '$1\n    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />');
    if (!manifest.includes("android.permission.SCHEDULE_EXACT_ALARM")) throw new Error("Android manifest could not be prepared.");
  }
  if (manifest !== originalManifest) writeFileSync(manifestPath, manifest);
}
