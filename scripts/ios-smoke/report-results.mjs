import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [directory, ...codes] = process.argv.slice(2);
const checks = ["UIKit", "App Intents", "Reinstall", "WebView", "Local integration"];
if (!directory || codes.length !== checks.length ||
    codes.some(code => !/^\d+$/.test(code) || Number(code) > 255)) {
  throw new Error("Missing or invalid smoke test exit code");
}

const results = checks.map((check, index) => {
  const exitCode = Number(codes[index]);
  if (check === "App Intents" && exitCode !== 0) {
    const log = readFileSync(join(directory, "intents.log"), "utf8");
    if (/Symbol not found: .*AppIntentsServices/.test(log) && !/Test Case .+ started\./.test(log)) {
      return { check, exitCode, status: "skipped", reason: "AppIntentsServices symbol unavailable" };
    }
  }
  return { check, exitCode, status: exitCode === 0 ? "passed" : "failed" };
});

// Do not export raw XCTest logs or app content into the job summary.
const complete = results.every(result => result.status === "passed");
writeFileSync(join(directory, "smoke-results.json"), JSON.stringify({ complete, results }, null, 2));
const summary = [
  "### iOS smoke checks",
  "| Check | Status | Exit | Reason |",
  "| --- | --- | --- | --- |",
  ...results.map(row => `| ${row.check} | ${row.status} | ${row.exitCode} | ${row.reason ?? ""} |`),
  "",
].join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if (!complete) process.exitCode = 1;
