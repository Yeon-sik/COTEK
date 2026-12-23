import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const evidence = JSON.parse(await readFile(process.argv[2], "utf8"));
for (const key of [
  "passwordSignIn", "signOut", "get_personal_os_sync_cursor_v1", "read_personal_os_sync_changes_v1",
  "read_finance_summary_daily", "read_weight_records", "deviceHeartbeat", "peerPresence",
  "authenticatedSubscription", "sentRealtimeNote", "outage", "recoveredUpload",
]) {
  assert.ok(Number.isInteger(evidence[key]) && evidence[key] > 0, "Missing simulator network evidence: " + key);
}
console.log("Verified app authentication, PostgreSQL change feed, push after outage, WebSocket delivery, presence, CashOS and Fitness requests against the loopback fixture.");
