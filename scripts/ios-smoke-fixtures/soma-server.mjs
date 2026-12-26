// Loopback contract double for the Debug iOS simulator. This does not test
// production authentication or RLS. No external data, accounts or requests.
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { join } from "node:path";

const dir = process.argv[2];
const tls = { cert: readFileSync(join(dir, "leaf.pem")), key: readFileSync(join(dir, "leaf.key")) };
const account = randomUUID();
const invited = randomUUID();
let pendingLink;
const seed = {
  id: randomUUID(), kind: "NOTE", title: "다른 기기의 메모", content: "받은 기록",
  done: false, deleted: false, day: null, start: null, finish: null, until: null, revision: 1, change: 1,
};
const rows = new Map([[seed.id, seed]]);
const receipts = new Map();
let highest = 1;
let installation;
let user;
let pending;
let token;
const seen = new Set();
const required = [
  "accounts/options", "accounts/request", "wrong-code", "accounts", "sessions", "pull", "NOTE", "EVENT", "TASK",
  "done", "delete", "sessions/end", "sessions/revoke-all",
  "accounts/invite", "invited-pull", "me/email/request", "me/email/confirm", "invited-end",
];
const prefix = "/functions/v1/soma-cotek/v1/";
const server = createServer(tls, async (req, res) => {
  function respond(status, data) {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(data));
  }
  try {
    if (req.method === "GET" && req.url === "/ready") return respond(200, {});
    if (req.method === "GET" && req.url === "/verify") {
      const missing = required.filter(v => !seen.has(v));
      if (missing.length) console.log("Missing test stages", missing.join(", "));
      return respond(!token && !missing.length ? 200 : 409, { missing });
    }
    if (req.method !== "POST" || !req.url.startsWith(prefix)) return respond(404, {});
    const route = req.url.slice(prefix.length);
    let input = "";
    req.setEncoding("utf8");
    for await (const part of req) {
      input += part;
      if (input.length > 8192) return respond(413, {});
    }
    const message = JSON.parse(input);
    if (!/^[0-9a-f-]{36}$/.test(message.installation) || (installation && message.installation !== installation)) {
      return respond(401, {});
    }
    if (route === "accounts/options") {
      // The live service offers one method at a time. Both forms are tested here.
      if (req.headers.authorization || Object.keys(message).join() !== "installation") return respond(400, {});
      seen.add(route);
      return respond(200, { invite: true, email: true });
    }
    if (route === "accounts/request") {
      if (req.headers.authorization || user || !/^test_iphone_[a-z0-9]{5,16}@example[.]test$/.test(message.email)
        || Object.keys(message).sort().join() !== "email,installation") return respond(400, {});
      pending = { email: message.email, installation: message.installation, challenge: randomBytes(32).toString("hex") };
      seen.add(route);
      return respond(200, { challenge: pending.challenge, expiresIn: 600 });
    }
    if (route === "accounts" || route === "sessions") {
      if (req.headers.authorization || message.password !== "sim-only-" + message.email) return respond(401, {});
      if (route === "accounts") {
        if (user || !pending || pending.email !== message.email || pending.installation !== message.installation
          || message.challenge !== pending.challenge) return respond(401, {});
        if (message.code !== "024681") {
          seen.add("wrong-code");
          return respond(401, { error: "verification" });
        }
        installation = message.installation;
        user = message.email;
        pending = undefined;
      }
      if (user !== message.email || token) return respond(401, {});
      token = randomBytes(32).toString("hex");
      seen.add(route);
      return respond(200, { token, account, expires: new Date(Date.now() + 3600000).toISOString() });
    }
    if (route === "accounts/invite") {
      if (token || req.headers.authorization || !seen.has("sessions/revoke-all") || seen.has(route)
        || !/^invite_[a-z0-9]{5,16}$/.test(message.login) || message.email !== message.login + "@example.test"
        || message.invite !== "a1".repeat(32) || message.password !== "sim-only-" + message.login) {
        return respond(401, { error: "invitation" });
      }
      user = message.email;
      token = randomBytes(32).toString("hex");
      seen.add(route);
      return respond(200, {
        token, account: invited, email: user, emailVerified: false, expires: new Date(Date.now() + 3600000).toISOString(),
      });
    }
    if (!token || req.headers.authorization !== "Bearer " + token) return respond(401, {});
    if (seen.has("accounts/invite")) {
      if (route === "cotek/changes") {
        seen.add("invited-pull");
        return respond(200, { changes: [], more: false, cursor: 0 });
      }
      if (route === "sessions/end") {
        token = null;
        seen.add("invited-end");
        return respond(200, { account: invited });
      }
      if (message.email !== user || seen.has("me/email/confirm")) return respond(400, {});
      if (route === "me/email/request" && Object.keys(message).sort().join() === "email,installation") {
        pendingLink = randomBytes(32).toString("hex");
        seen.add(route);
        return respond(200, { challenge: pendingLink, expiresIn: 600 });
      }
      if (route !== "me/email/confirm" || !pendingLink || message.challenge !== pendingLink || message.code !== "135790") {
        return respond(401, { error: "verification" });
      }
      pendingLink = undefined;
      seen.add(route);
      return respond(200, { account: invited, email: user, emailVerified: true });
    }
    if (route === "sessions/end" || route === "sessions/revoke-all") {
      token = null;
      seen.add(route);
      return respond(200, { account });
    }
    if (route === "cotek/changes") {
      seen.add("pull");
      const changes = [...rows.values()].filter(row => row.change > message.cursor).sort((a, b) => a.change - b.change);
      return respond(200, { changes, more: false, cursor: highest });
    }
    if (route !== "cotek/save") return respond(404, {});
    const { request, base, ...item } = message.command;
    if (receipts.has(request)) return respond(200, receipts.get(request));
    if ((rows.get(item.id)?.revision ?? 0) !== base) return respond(409, {});
    if (item.owner_id || item.account || !["NOTE", "EVENT", "TASK"].includes(item.kind)) return respond(400, {});
    if (item.kind === "EVENT" && (item.day !== "2027-03-22" || item.start !== "09:30"
      || item.finish !== "2027-03-22" || item.until !== "10:45")) return respond(400, {});
    const ack = { change: ++highest, revision: base + 1 };
    seen.add(item.kind);
    if (item.kind === "TASK" && item.done && base === 1) seen.add("done");
    if (item.kind === "NOTE" && item.deleted && base === 1) seen.add("delete");
    rows.set(item.id, { ...item, ...ack, ...(item.deleted ? { title: "", content: "" } : {}) });
    receipts.set(request, ack);
    return respond(200, ack);
  } catch {
    return respond(400, {});
  }
});
server.listen(17685, "127.0.0.1");
