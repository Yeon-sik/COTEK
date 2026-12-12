import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

// Test the reporter with synthetic exit codes only. Never launch Xcode.
function report(codes: number[], log = "") {
  const dir = mkdtempSync(join(tmpdir(), "ctk-report-"));
  try {
    writeFileSync(join(dir, "intents.log"), log);
    const summary = join(dir, "summary.md");
    const result = spawnSync(process.execPath, [
      "scripts/ios-smoke/report-results.mjs", dir, ...codes.map(String),
    ], { env: { ...process.env, GITHUB_STEP_SUMMARY: summary }, encoding: "utf8" });
    expect(result.stderr).toBe("");
    const data = JSON.parse(readFileSync(join(dir, "smoke-results.json"), "utf8"));
    return { ...data, exit: result.status, summary: readFileSync(summary, "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it("accepts a complete iOS run", () => {
  expect(report([0, 0, 0, 0, 0])).toMatchObject({ complete: true, exit: 0 });
});

const mismatch = "Symbol not found: _AppIntentsServices\nfixture-private-text";
it("keeps unavailable App Intents separate from failures and blocks incomplete runs", () => {
  const result = report([65, 65, 0, 1, 0], mismatch);
  expect(result).toMatchObject({ complete: false, exit: 1 });
  expect(result.results.map((row: { status: string }) => row.status))
    .toEqual(["failed", "skipped", "passed", "failed", "passed"]);
  expect(result.summary).toContain("App Intents | skipped | 65");
  expect(JSON.stringify(result)).not.toContain("fixture-private-text");
  expect(report([0, 65, 0, 0, 0], mismatch).exit).toBe(1);
});

it.each(["assertion failure", "Test Case 'Intent' started.\n" + mismatch])(
  "does not mask an actual App Intents failure", log => {
    expect(report([0, 65, 0, 0, 0], log).results[1].status).toBe("failed");
  },
);
