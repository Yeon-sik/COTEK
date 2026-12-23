import { createHmac, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:https";
import { join } from "node:path";
import { WebSocketServer } from "ws";
import { knownTables, openFixtureDatabase, owner, peerId, peerNoteId } from "./database.mjs";

const directory = process.argv[2];
const port = Number(process.argv[3] ?? 17683);
const email = "ios@example.test";
const password = "Fixture123";
const publicKey = "local-ios-fixture";
const actor = { id: owner, email, role: "authenticated", aud: "authenticated",
  app_metadata: { provider: "email" }, user_metadata: {}, created_at: new Date().toISOString() };
const secret = randomUUID();
let activeToken;
const counters = {};
let unavailable = false;
const subscriptions = new Map();
const store = await openFixtureDatabase();
function record(action) { counters[action] = (counters[action] ?? 0) + 1; }
function session() {
  const base = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const issued = Math.floor(Date.now()/1000);
  const body = base({ alg: "HS256", typ: "JWT" }) + "." + base({
    sub: owner, role: actor.role, aud: actor.aud, email, iat: issued, exp: issued+3600, session_id: randomUUID(),
  });
  activeToken = body + "." + createHmac("sha256", secret).update(body).digest("base64url");
  return { access_token: activeToken, token_type: "bearer", expires_in: 3600,
    expires_at: issued+3600, refresh_token: "local-only-refresh", user: actor };
}
const endpoint = createServer({ key: await readFile(join(directory,"leaf.key")),
  cert: await readFile(join(directory,"leaf.pem")) }, async (request,response) => {
  const url = new URL(request.url, "https://127.0.0.1");
  function json(status, body) {
    response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(status === 204 ? undefined : JSON.stringify(body));
  }
  try {
    const origin = request.headers.origin;
    if (origin) {
      if (!["tauri://localhost", "https://tauri.localhost", "http://tauri.localhost", "null"].includes(origin)) {
        return json(403, { error: "Unexpected origin" });
      }
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      response.setHeader("Access-Control-Allow-Headers", request.headers["access-control-request-headers"] ?? "authorization,apikey,content-type");
      response.setHeader("Access-Control-Expose-Headers", "content-range");
    }
    if (request.method === "OPTIONS") return json(204);
    if (url.pathname === "/ready") return json(200, { ready: true });
    let raw = "";
    for await (const bytes of request) {
      raw += bytes.toString();
      if (raw.length > 1024 * 1024) return json(413, { error: "Fixture body too large" });
    }
    const body = raw ? JSON.parse(raw) : {};
    if (url.pathname.startsWith("/driver/")) {
      if (origin || request.headers["x-fixture-driver"] !== "ios-ui") return json(403, {});
      const command = url.pathname.slice("/driver/".length);
      if (command === "state" && request.method === "GET") return json(200, counters);
      if (request.method !== "POST") return json(405, {});
      if (command === "offline") {
        unavailable = true;
        for (const socket of subscriptions.keys()) socket.close(1001);
      } else if (command === "online") {
        unavailable = false;
      } else if (command === "publish") {
        const row = { id: peerNoteId, user_id: owner, title: "Network peer memo", content: "Network peer memo",
          created_at: new Date().toISOString(), updated_at: new Date().toISOString(), deleted_at: null, device_id: peerId };
        await store.write("notes", row);
        for (const [socket, { topic, joinRef, notes }] of subscriptions) {
          socket.send(JSON.stringify([joinRef, null, topic, "postgres_changes", { ids: [notes.id],
            data: { schema: "public", table: "notes", type: "INSERT", record: row, old_record: {}, columns: [], commit_timestamp: row.updated_at } }]));
          record("sentRealtimeNote");
        }
      } else if (command === "finish") {
        await writeFile(join(directory, "evidence.json"), JSON.stringify(counters, null, 2));
      } else return json(404, {});
      return json(200, counters);
    }
    if (unavailable) { record("outage"); return json(503, { message: "Synthetic backend disconnected" }); }
    if (request.headers.apikey !== publicKey) return json(401, { error: "Fixture key required" });
    if (url.pathname === "/auth/v1/token" && request.method === "POST") {
      if (body.email !== email || body.password !== password) return json(400, { msg: "Unknown synthetic account" });
      record("passwordSignIn"); return json(200, session());
    }
    if (!activeToken || request.headers.authorization !== "Bearer " + activeToken) return json(401, { message: "Fixture session required" });
    if (url.pathname === "/auth/v1/user") return json(200, actor);
    if (url.pathname === "/auth/v1/logout") { activeToken = undefined; record("signOut"); return json(204); }
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const name = url.pathname.slice("/rest/v1/rpc/".length);
      const result = await store.rpc(name, body);
      record(name); return json(200, result);
    }
    const table = url.pathname.replace(/^\/rest\/v1\//, "");
    if (!knownTables.has(table)) return json(404, { message: "Unsupported fixture endpoint" });
    if (request.method === "GET") {
      const rows = await store.read(table, url.searchParams);
      if (rows.length && ["finance_summary_daily","weight_records"].includes(table)) record("read_" + table);
      if (table === "devices" && url.searchParams.has("last_seen_at") && rows.some(r => r.id === peerId)) record("peerPresence");
      return json(200, rows);
    }
    if (request.method === "POST" && ["notes","devices"].includes(table)) {
      const rows = Array.isArray(body) ? body : [body];
      await store.db.transaction(async tx => { for (const row of rows) await store.write(table, row, tx); });
      if (table === "devices" && rows.some(r => r.id !== peerId)) record("deviceHeartbeat");
      if (table === "notes" && rows.some(r => r.content.includes("Network queued memo"))) record("recoveredUpload");
      return json(201, []);
    }
    return json(405, { error: "Unexpected fixture mutation" });
  } catch (error) {
    // Log request shape and the diagnostic. Never log credentials, headers or bodies.
    console.error(request.method, url.pathname, error.message);
    return json(400, { message: String(error.message) });
  }
});

// supabase-js is pinned to the Phoenix v2 JSON-array format for channel and change messages.
const ws = new WebSocketServer({ noServer: true, maxPayload: 65536 });
endpoint.on("upgrade", (request,socket,head) => {
  const url = new URL(request.url, "https://127.0.0.1");
  if (unavailable || url.pathname !== "/realtime/v1/websocket" || url.searchParams.get("apikey") !== publicKey) {
    socket.destroy(); return;
  }
  ws.handleUpgrade(request,socket,head, client => ws.emit("connection", client));
});
ws.on("connection", socket => {
  socket.on("close", () => subscriptions.delete(socket));
  socket.on("error", () => subscriptions.delete(socket));
  socket.on("message", data => {
    try {
      const [joinRef,ref,topic,event,payload] = JSON.parse(data);
      let response = {};
      if (event === "phx_join") {
        const bindings = payload.config.postgres_changes.map((binding,index) => ({ ...binding, id: index+1 }));
        const notes = bindings.find(b => b.table === "notes" && b.schema === "public" && b.filter === "user_id=eq." + owner);
        if (!activeToken || payload.access_token !== activeToken || !notes) { socket.close(1008); return; }
        subscriptions.set(socket,{ joinRef,topic,notes });
        record("authenticatedSubscription");
        response = { postgres_changes: bindings };
      }
      socket.send(JSON.stringify([joinRef,ref,topic,"phx_reply",{status:"ok",response}]));
    } catch { socket.close(1007); }
  });
});

async function heartbeat() {
  await store.write("devices", { id: peerId, user_id: owner, name: "Fixture Windows", last_seen_at: new Date().toISOString(), app_version: "fixture" });
}
await heartbeat();
const timer = setInterval(() => { heartbeat().catch(error => console.error(error.message)); }, 15000);
endpoint.listen(port, "127.0.0.1", () => console.log("Synthetic backend listening on loopback", port));
process.on("SIGTERM", () => {
  clearInterval(timer);
  for (const client of ws.clients) client.terminate();
  endpoint.close(() => process.exit(0));
});
