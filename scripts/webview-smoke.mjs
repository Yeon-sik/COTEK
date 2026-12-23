import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";

const [port, step, evidencePath, edition = "personal"] = process.argv.slice(2);
if (!["memo", "task", "verify", "reopen", "upgrade", "damaged", "interactions", "soma"].includes(step) || !evidencePath) {
  throw Error("Expected port, memo/task/verify/reopen/upgrade/damaged/interactions, and a test evidence path");
}
async function until(check, description) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await pause(100);
  }
  throw Error(typeof description === "function" ? description() : description);
}
let targetStatus = "";
const target = await until(async () => {
  try {
    const response = await fetch("http://127.0.0.1:" + port + "/json/list", { signal: AbortSignal.timeout(2000) });
    const pages = await response.json();
    targetStatus = JSON.stringify(pages.map(({ type, url }) => ({ type, url })));
    // Android can leave a detached WebView in /json/list after first-launch
    // activity recreation. A stale target still has the URL but cannot receive IPC.
    return pages.find(page => {
      if (page.type !== "page" || !/tauri\.localhost|tauri:\/\/localhost/.test(page.url)) return false;
      if (!page.description?.startsWith("{")) return true;
      const view = JSON.parse(page.description);
      return view.attached !== false && view.empty !== true && view.visible !== false;
    });
  } catch (error) {
    targetStatus = error.cause?.code ?? error.message;
    return null;
  }
}, () => "Application WebView did not start. CDP: " + targetStatus);
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});
let serial = 0;
function evaluate(expression, timeout = 10000) {
  const id = ++serial;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.removeEventListener("message", listener); reject(Error("WebView timed out")); }, timeout);
    function listener(event) {
      const msg = JSON.parse(event.data);
      if (msg.id !== id) return;
      clearTimeout(timer);
      socket.removeEventListener("message", listener);
      if (msg.error || msg.result.exceptionDetails) reject(Error(JSON.stringify(msg.error || msg.result.exceptionDetails)));
      else resolve(msg.result.result.value);
    }
    socket.addEventListener("message", listener);
    socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } }));
  });
}
async function inspectRecords() {
  // On a legacy installation the first native checkpoint is written after the home shell mounts.
  const saved = await until(() => evaluate('window.__TAURI_INTERNALS__.invoke("load_local_snapshot")'), "Native checkpoint was never created");
  assert.equal(saved?.version, 2, "missing native checkpoint");
  assert.ok(Number.isSafeInteger(saved.revision) && saved.revision > 0);
  const data = saved.snapshot;
  const notes = data.notes.filter(n => (n.title + n.content).includes("Local smoke memo") && !n.deletedAt);
  const tasks = data.tasks.filter(t => t.text === "Local smoke task" && !t.deletedAt);
  assert.equal(notes.length, 1, "persisted memo count");
  assert.equal(tasks.length, 1, "persisted task count");
  const [note] = notes;
  const [task] = tasks;
  const device = await evaluate('window.__TAURI_INTERNALS__.invoke("load_persisted_device")');
  assert.ok(device?.id && note.id && task.id);
  assert.notEqual(note.id, task.id);
  assert.equal(note.deviceId, device.id);
  assert.equal(task.deviceId, device.id);
  function queueRevision(collection, id) {
    const pending = data.syncState.pending.filter(row => row.collection === collection && row.id === id);
    assert.equal(pending.length, 1, "missing or duplicate offline revision for " + collection);
    assert.ok(Number.isSafeInteger(pending[0].revision) && pending[0].revision > 0);
    return pending[0].revision;
  }
  return { deviceId: device.id, noteId: note.id, taskId: task.id,
    noteRevision: queueRevision("notes", note.id), taskRevision: queueRevision("tasks", task.id) };
}

async function clickNavigation(label, button) {
  const selector = JSON.stringify('[aria-label="' + label + '"] button');
  await until(() => evaluate('(() => { const button = [...document.querySelectorAll(' + selector +
    ')].find(node => node.textContent.trim() === ' + JSON.stringify(button) +
    '); if (!button) return false; button.click(); return true; })()'), "Missing navigation button: " + button);
}

async function verifyMemoControls() {
  await evaluate('document.querySelector("#records-memo [aria-label=\'메모 삭제\']").click()');
  await until(() => evaluate('Boolean(document.querySelector("#records-memo [aria-label=\'메모 삭제 확정\']"))'),
    "Memo deletion must ask for confirmation");
  await evaluate('document.querySelector("#records-memo [aria-label=\'메모 삭제 확인\'] button").click()');
  await until(() => evaluate('!document.querySelector("#records-memo [aria-label=\'메모 삭제 확인\']")'),
    "Memo deletion did not cancel");
  for (const [query, count] of [["missing fixture", 0], ["SMOKE MEMO", 1]]) {
    await evaluate(`(() => {
      const field = document.querySelector('#records-memo [aria-label="메모 검색"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, ${JSON.stringify(query)});
      field.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await until(() => evaluate(`document.querySelectorAll("#records-memo [data-note-id]").length === ${count}`),
      "Unexpected memo search results after cancelled deletion");
  }
}

try {
  await until(() => evaluate('Boolean(document.querySelector("[aria-label=\'빠른 입력 열기\']"))'), "Missing home screen");
  if (step === "soma") {
    const records = await inspectRecords();
    const isPublic = edition === "public";
    const fixture = JSON.parse(await readFile(process.env.SOMA_TEST_ACCOUNTS, "utf8")).a;
    assert.ok(fixture.email.endsWith("@example.test"));
    await clickNavigation("주요 화면", "설정");
    await until(() => evaluate('document.querySelector(\'[aria-label="SOMA 이메일"]\') && !document.querySelector(\'[aria-label="SOMA 이메일"]\').form.querySelector("button").disabled'), "Missing SOMA login");
    assert.equal(await evaluate('document.body.textContent.includes("GitHub 연결")'), !isPublic);
    if (isPublic) {
      for (const command of ["load_runtime_config", "github_config_status", "knowledge_vault_get_config", "db_editor_pat_status"]) {
        const rejected = await evaluate('window.__TAURI_INTERNALS__.invoke(' + JSON.stringify(command) + ').then(() => false, () => true)');
        assert.equal(rejected, true, command);
      }
    }
    await evaluate('(() => { const f=document.querySelector(\'[aria-label="SOMA 이메일"]\').form; f.elements.email.value='
      + JSON.stringify(fixture.email) + '; f.elements.password.value=' + JSON.stringify(fixture.password)
      + '; f.requestSubmit(); })()');
    await until(() => evaluate('document.body.innerText.includes("SOMA 로그아웃")'), "Login failed");
    assert.equal(await evaluate('window.__TAURI_INTERNALS__.invoke("soma_profile").then(p => Boolean(p.soma_user_id) && !("access_token" in p))'), true);
    await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="SOMA 로그아웃").click()');
    await until(() => evaluate('Boolean(document.querySelector(\'[aria-label="SOMA 이메일"]\'))'), "Logout failed");
    assert.equal(await evaluate('window.__TAURI_INTERNALS__.invoke("soma_profile")'), null);
    assert.deepEqual(await inspectRecords(), records);
    console.log("PASS " + edition + " SOMA login/logout, edition controls, isolated offline records");
  } else if (step === "interactions") {
    // Reuse only the shared DOM flows in a fresh Windows profile. Native iOS
    // permissions, notifications, workspaces and file pickers need their own host.
    const script = await readFile(new URL("./ios-smoke/WebTests/flows.js", import.meta.url), "utf8");
    for (const flow of edition === "public" ? ["records", "planning", "overview", "projects"] : ["records", "planning", "overview"]) {
      const result = await evaluate(`(async (flow) => {\n${script}\n})(${JSON.stringify(flow)})`, 45000);
      assert.equal(result, flow, result?.failure || "Unexpected WebView result for " + flow);
      console.log("Windows WebView2 interactions: " + flow + " passed.");
    }
  } else if (step === "damaged") {
    await until(() => evaluate('document.body.innerText.includes("복구 사본")'), "Missing local recovery notice");
    await clickNavigation("주요 화면", "기록");
    await clickNavigation("기록 분류", "할 일");
    await until(() => evaluate('document.querySelector("#records-tasks")?.innerText.includes("기록 입력을 중지했습니다")'),
      "Task input is still available on a damaged store");
    await pause(1500); // Wait beyond the normal debounced save.
    assert.equal(await evaluate('localStorage.getItem("localsyncmemo:snapshot:v2") === null'), true,
      "damaged checkpoint was mirrored");
    console.log("damaged: verified recovery notice and no WebView snapshot write.");
  } else if (step === "verify" || step === "reopen" || step === "upgrade") {
    const records = await inspectRecords();
    if (step === "verify") await writeFile(evidencePath, JSON.stringify(records));
    else assert.deepEqual(records, JSON.parse(await readFile(evidencePath, "utf8")), "cold start changed record, device or queued revision");
    await clickNavigation("주요 화면", "기록");
    await clickNavigation("기록 분류", "메모");
    await until(() => evaluate('document.querySelector("#records-memo")?.innerText.includes("Local smoke memo")'), "Memo missing from Records");
    if (step === "verify") {
      await verifyMemoControls();
      await clickNavigation("기록 분류", "전체");
      await until(() => evaluate(`(() => {
        const region = document.querySelector('[aria-label="선택 날짜 기록"]');
        const jump = region && [...document.querySelectorAll("button[aria-controls]")].find(b => b.getAttribute("aria-controls") === region.id);
        jump?.click();
        return !!region && document.activeElement === region;
      })()`), "Selected date jump did not transfer focus");
      console.log("verify: confirmed memo search, cancelled deletion and selected date focus.");
    }
    await clickNavigation("기록 분류", "할 일");
    await until(() => evaluate('[...document.querySelectorAll("#records-tasks input")].some(el => el.value === "Local smoke task")'), "Task missing from Records");
    console.log(step + ": verified native records, device identity, offline queue and Records screens.");
  } else {
    await evaluate('document.querySelector("[aria-label=\'빠른 입력 열기\']").click()');
    await until(() => evaluate('Boolean(document.querySelector("[aria-label=\'빠른 입력\'] textarea"))'), "Quick capture failed to open");
    if (step === "memo") await evaluate('[...document.querySelectorAll("[role=dialog] button")].find(b => b.textContent.trim() === "메모").click()');
    const content = JSON.stringify("Local smoke " + step);
    await until(() => evaluate('[...document.querySelectorAll("[role=dialog] button")].some(b => b.textContent.trim() === "저장" && !b.disabled)'), "Local store did not become ready");
    await evaluate('(function(){const e=document.querySelector("[role=dialog] textarea"); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,' + content + '); e.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await evaluate('[...document.querySelectorAll("[role=dialog] button")].find(b => b.textContent.trim() === "저장").click()');
    await until(async () => {
      const message = await evaluate('document.querySelector("[role=dialog] [role=alert]")?.textContent');
      if (message) throw Error("Quick capture: " + message);
      return evaluate('!document.querySelector("[aria-label=\'빠른 입력\']")');
    }, "Quick capture did not commit");
  }
} catch (error) {
  const ui = await evaluate('({target:window.__PERSONAL_OS_TARGET__,dialog:document.querySelector("[role=dialog]")?.innerText,alerts:[...document.querySelectorAll("[role=alert]")].map(e=>e.textContent)})').catch(() => null);
  const status = await evaluate(`Promise.all([
    "load_runtime_config", "load_persisted_device", "load_local_snapshot"
  ].map(async command => [command, await Promise.race([
    Promise.resolve().then(() => window.__TAURI_INTERNALS__.invoke(command)).then(
      () => "responded", () => "rejected"
    ),
    new Promise(resolve => setTimeout(() => resolve("timed out"), 2500))
  ])]))`).catch(() => null);
  if (ui || status) console.error({ ui, ipc: status });
  throw error;
} finally { socket.close(); }
