// Executed by XCTest inside the archived application's WKWebView. Drive React
// through its normal controls. No storage, HTTP or Tauri command is invoked here.
const publicEdition = document.documentElement.dataset.cotekEdition === "public";
const tick = (ms = 45) => new Promise(resolve => setTimeout(resolve, ms));
// Report only steps defined by this fixture. Do not copy WebView text or exception messages into CI.
let step = "start";
class FlowFailure extends Error {}
async function wait(read, message) {
  step = message;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const value = read();
    if (value) return value;
    await tick();
  }
  throw new FlowFailure("timeout");
}
function buttons(label, root = document) {
  return [...root.querySelectorAll("button")].filter(node =>
    (node.getAttribute("aria-label") || node.textContent.trim()) === label);
}
function fieldByLabel(label, root = document) {
  return [...root.querySelectorAll("label")].find(node =>
    node.querySelector("span")?.textContent.trim() === label)?.querySelector("input,textarea,select");
}
async function click(get, message) {
  const target = await wait(() => {
    const node = get();
    return node && !node.disabled && node;
  }, message);
  target.click();
  await tick();
}
async function tap(label, root = document) {
  await click(() => buttons(label, root)[0], label);
}
async function write(get, value, message) {
  const control = await wait(get, message);
  const prototype = control instanceof HTMLSelectElement ? HTMLSelectElement.prototype :
    control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(control, value);
  control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? "change" : "input", {bubbles: true}));
  await tick();
}
const tab = async label => tap(label, document.querySelector('[aria-label="주요 화면"]'));
async function section(label) {
  await tab("기록");
  await tap(label, await wait(() => document.querySelector('[aria-label="기록 분류"]'), "기록 분류"));
}
const rowFor = text => [...document.querySelectorAll("[data-task-row-id]")].find(row =>
  row.querySelector('[aria-label="할 일 내용"]')?.value === text);
async function createTask(text) {
  await tap("오늘 할 일 입력 열기");
  await write(() => document.querySelector("#records-tasks form input:not([type=date]):not([type=time])"), text, "새 작업 입력");
  await tap("할 일 생성");
  return wait(() => rowFor(text), "생성한 작업 확인");
}
const runId = Date.now().toString(36);

async function records() {
  await section("메모");
  await tap("메모 추가");
  const title = "Parity note " + runId;
  await write(() => document.querySelector('[aria-label="메모 제목"]'), title, "메모 제목");
  const body = await wait(() => document.querySelector('[contenteditable=true][aria-label="메모 내용"]'), "메모 내용");
  body.textContent = "Edited in the running app";
  body.dispatchEvent(new InputEvent("input", {bubbles: true, inputType: "insertText", data: body.textContent}));
  await section("할 일");
  const first = "Parity task " + runId, renamed = first + " edited";
  await createTask(first);
  await write(() => rowFor(first)?.querySelector('[aria-label="할 일 내용"]'), renamed, "할 일 수정");
  await click(() => rowFor(renamed)?.querySelector('[aria-label="완료 여부"]'), "할 일 완료");
  await write(() => document.querySelector('[aria-label="할 일 상태 필터"]'), "completed", "완료 목록");
  await wait(() => rowFor(renamed)?.querySelector("input[type=checkbox]")?.checked, "완료 기록에서 재조회");
  await tap("할 일 삭제", rowFor(renamed));
  await wait(() => !rowFor(renamed), "완료된 할 일 삭제 반영");
  await section("메모");
  const findNote = () => [...document.querySelectorAll("#records-memo button")].find(node => node.textContent.includes(title));
  await click(findNote, "저장한 메모 다시 선택");
  await wait(() => document.querySelector('[aria-label="메모 내용"]').textContent.includes("Edited in the running app"), "수정한 메모 본문 복원");
  await tap("메모 삭제", findNote().parentElement);
  await tap("메모 삭제 확정", findNote().parentElement);
  await wait(() => !findNote(), "메모 삭제 반영");
}

async function planning() {
  await section("할 일");
  const prefix = "Plan " + runId;
  const a = prefix + " A", b = prefix + " B";
  await createTask(a);
  await createTask(b);
  await write(() => document.querySelector('[aria-label="할 일 검색"]'), prefix, "테스트 작업 찾기");
  await tap("오늘 할 일에서 제거", rowFor(a));
  await wait(() => buttons("오늘 할 일로 지정", rowFor(a)).length, "계획일 해제");
  await tap("오늘 할 일로 지정", rowFor(a));
  await wait(() => buttons("오늘 할 일에서 제거", rowFor(a)).length, "계획일 다시 지정");
  const rows = () => [...document.querySelectorAll("[data-task-row-id]")].filter(row => row === rowFor(a) || row === rowFor(b));
  const before = rows().map(row => row.dataset.taskRowId);
  if (before.length !== 2) throw new FlowFailure("Expected two sortable tasks");
  const [first, second] = rows();
  first.querySelector("button[aria-label$='순서 변경']").dispatchEvent(new PointerEvent("pointerdown", {button: 0, bubbles: true, pointerId: 1}));
  await tick();
  second.scrollIntoView({block: "center", behavior: "instant"});
  await tick();
  const box = second.getBoundingClientRect();
  const point = {clientX: box.left + 18, clientY: box.top + box.height * 0.72, bubbles: true, pointerId: 1};
  const hit = document.elementFromPoint(point.clientX, point.clientY);
  if (hit?.closest("[data-task-row-id]") !== second) throw new FlowFailure("The reorder target is clipped");
  hit.dispatchEvent(new PointerEvent("pointermove", point));
  window.dispatchEvent(new PointerEvent("pointerup", point));
  await wait(() => rows()[0]?.dataset.taskRowId === before[1], "드래그 후 작업 순서");
  await tap("설명 · 하위 항목 · 반복 설정", rowFor(a));
  await write(() => rowFor(a).querySelector('[aria-label="반복 설정"] select'), "WEEKLY", "매주 반복");
  await tap("세부 내용 저장", rowFor(a));
  await wait(() => rowFor(a)?.innerText.includes("1주마다"), "저장된 반복 설정");
}

async function overview() {
  await tab("홈");
  await wait(() => document.querySelector('[aria-label="홈"]'), "홈 대시보드");
  await section("전체");
  await tap("월");
  const month = () => document.querySelector('button[aria-label*=" · 일정 "]')?.getAttribute("aria-label")?.slice(0, 7);
  const original = await wait(month, "월간 달력 날짜");
  await tap("이전 달");
  await wait(() => month() && month() !== original, "이전 달 이동");
  await tap("다음 달");
  await wait(() => month() === original, "원래 달 복귀");
  await tap("주");
  await wait(() => buttons("주")[0]?.getAttribute("aria-pressed") === "true", "주간 달력");
  await tap("일");
  await wait(() => buttons("일")[0]?.getAttribute("aria-pressed") === "true", "일간 달력");
  if (!publicEdition) {
    await section("건강");
    await tap("통계");
    await wait(() => document.querySelector("#records-fitness")?.innerText.includes("운동 요약") &&
      document.querySelector("#records-fitness")?.innerText.includes("식단 요약"), "건강 기간별 통계");
  }
  await tab("설정");
  for (const label of ["다크", "화이트", "시스템"]) {
    await tap(label);
    await wait(() => buttons(label)[0]?.getAttribute("aria-pressed") === "true", "화면 모드 " + label);
    if (label !== "시스템") {
      await wait(() => document.documentElement.classList.contains("dark") === (label === "다크"), "적용된 테마");
    }
  }
}

async function projects() {
  const name = "Project " + runId, stream = "Stream " + runId, milestone = "Milestone " + runId;
  await tab("프로젝트");
  await tap("새 프로젝트");
  await write(() => fieldByLabel("이름"), name, "프로젝트 이름");
  const projectForm = fieldByLabel("이름").closest("form");
  if (!publicEdition) {
    await click(() => [...projectForm.querySelectorAll("label")].find(label =>
      label.textContent.trim() === "GitHub 미연결")?.querySelector("input"), "GitHub 미연결");
  }
  await tap("저장", projectForm);
  await wait(() => [...document.querySelectorAll("h1")].some(heading => heading.textContent.trim() === name), "새 프로젝트 작업 공간");
  await tap("계획");
  await write(() => document.querySelector('[placeholder="마일스톤 추가"]'), milestone, "마일스톤 이름");
  const form = document.querySelector('[placeholder="마일스톤 추가"]').closest("form");
  await click(() => form.querySelector('[type="submit"]'), "마일스톤 추가");
  await wait(() => [...document.querySelectorAll("input")].some(input => input.value === milestone &&
    input !== form.querySelector("input")), "저장된 마일스톤");
  await tap("프로젝트 목록으로");
  await wait(() => document.querySelector(".os-project-content")?.innerText.includes(name), "목록에서 프로젝트 확인");
  await tap("워크스트림", document.querySelector(".os-project-content"));
  await tap("새 워크스트림");
  await write(() => fieldByLabel("이름"), stream, "워크스트림 이름");
  await tap("저장", fieldByLabel("이름").closest("form"));
  await wait(() => [...document.querySelectorAll(".os-project-content button")].some(node => node.textContent.includes(stream)), "저장된 워크스트림");
}

const notificationTask = "iOS native deadline fixture";
const notificationToggle = () => document.querySelector('[aria-label="마감 알림 사용"]');
async function notificationTime() {
  await tab("설정");
  const clock = () => document.querySelector('[aria-label="마감 알림 시각"]');
  await wait(() => clock() && !clock().disabled, "알림 시각 설정 가능");
  await write(clock, "09:11", "알림 시각 설정");
  await tab("홈");
  await tab("설정");
  await wait(() => clock()?.value === "09:11", "저장된 알림 시각");
}
async function createDeadline() {
  // The permission UI test runs in a separate launch. Wait for the app to restore
  // its enabled state and finish checking permission. Never enable it here.
  await tab("설정");
  await wait(() => {
    const toggle = notificationToggle();
    return toggle?.checked && !toggle.disabled;
  }, "마감 알림 사용 설정 복원");
  await section("할 일");
  await createTask(notificationTask);
  await click(() => rowFor(notificationTask)?.querySelector('[aria-label="설명 · 하위 항목 · 반복 설정"]'), "마감일 편집 열기");
  const future = new Date();
  future.setDate(future.getDate() + 6);
  const date = [future.getFullYear(), String(future.getMonth() + 1).padStart(2, "0"),
    String(future.getDate()).padStart(2, "0")].join("-");
  await write(() => rowFor(notificationTask)?.querySelector('input[aria-label$=" 마감일"]'), date, "실제 마감일 지정");
  await wait(() => rowFor(notificationTask)?.innerText.includes("마감 " + date), "마감일 반영");
}
async function completeDeadline() {
  await section("할 일");
  await click(() => rowFor(notificationTask)?.querySelector('[aria-label="완료 여부"]'), "알림 테스트 작업 완료");
  await wait(() => !rowFor(notificationTask), "미완료 목록에서 제외");
}

async function somaLanding() {
  // Only run in a hosted-capable CI build. A missing entry must fail.
  const panel = await wait(() => document.querySelector("dialog.soma-dialog[open]"), "SOMA panel");
  await wait(() => panel.querySelector('input[name="login"]'), "native signed-out profile");
  if (panel.querySelector('[role="status"]') || panel.querySelector('input[name="password"]')?.type !== "password") {
    throw new FlowFailure("native profile or password field");
  }
  await wait(() => panel.querySelector('h1')?.textContent === "SOMA 로그인"
    && buttons("로그인", panel).length && buttons("계정 만들기", panel).length
    && buttons("아이디 없이 사용", panel).length, "login first");
  return panel;
}

// The choice of methods appears once the native side has asked the server.
async function somaSignup(panel, method) {
  await tap("계정 만들기", panel);
  await wait(() => buttons(method, panel).length, "signup methods");
  await tap(method, panel);
}

async function somaEmail() {
  const panel = await somaLanding();
  await somaSignup(panel, "이메일로 가입");
  await wait(() => buttons("인증 코드 받기", panel).length && !panel.querySelector('input[name="password"]'), "email request");
}

async function somaDevice() {
  const panel = await wait(() => document.querySelector("dialog.soma-dialog[open]"), "active form");
  await tap("아이디 없이 사용", panel);
  await wait(() => !panel.open && document.querySelector("[data-soma-open]")?.getClientRects().length
    && buttons("SOMA 로그인").length, "signed-out local records");
}

async function somaInvite() {
  await somaDevice();
  await tap("SOMA 로그인");
  await somaEmail();
  const panel = document.querySelector("dialog.soma-dialog[open]");
  await tap("초대 코드로 가입", panel);
  await wait(() => panel.querySelector('input[name="invite"]')?.type === "password"
    && panel.querySelector('input[name="email"]')?.required === false
    && buttons("초대로 가입하기", panel).length, "invite form");
}

async function soma() {
  await tap("SOMA 로그인");
  await somaEmail();
  const panel = document.querySelector("dialog.soma-dialog[open]");
  await tap("이미 계정이 있어요", panel);
  await somaLanding();
  await write(() => panel.querySelector('[name="login"]'), "x", "invalid address");
  await write(() => panel.querySelector('[name="password"]'), "short", "invalid password");
  await tap("로그인", panel);
  await wait(() => panel.querySelector('[role="alert"]'), "invalid local input");
  await somaDevice();
  await somaWorkspace(panel);
}

// UI operations against the loopback contract double. No invocation is
// injected into the WebView and the native store is never touched by XCTest.
async function somaWorkspace(panel) {
  const user = "test_iphone_" + runId + "@example.test";
  const fill = (name, value) => write(() => panel.querySelector('[name="' + name + '"]'), value, name);
  const choose = label => tap(label, panel);
  const ready = () => wait(() => panel.querySelector('[role="status"] strong')?.textContent === "동기화 완료", "server acknowledgement");
  const record = title => [...panel.querySelectorAll("li")].find(li =>
    [...li.querySelectorAll("span")].some(span => span.textContent === title));
  await tap("SOMA 로그인");
  await somaSignup(panel, "이메일로 가입");
  await fill("login", user);
  await choose("인증 코드 받기");
  await wait(() => panel.querySelector('input[name="code"]'), "email code");
  await fill("password", "sim-only-" + user);
  await fill("confirm", "sim-only-" + user);
  await fill("code", "111111");
  await choose("인증하고 가입");
  await wait(() => panel.querySelector('[role="alert"]'), "wrong code refused");
  await fill("code", "024681");
  await choose("인증하고 가입");
  await ready();
  await wait(() => record("다른 기기의 메모"), "first pull");
  for (const kind of ["메모", "일정", "할 일"]) {
    await choose(kind);
    await choose(kind + " 추가");
    await fill("title", kind + " 시험");
    await fill("content", "아이폰 기록");
    if (kind === "일정") {
      await fill("day", "2027-03-22");
      await fill("start", "09:30");
      await fill("finish", "2027-03-22");
      await fill("until", "10:45");
    }
    await choose("저장");
    await ready();
    await wait(() => record(kind + " 시험"), "saved " + kind);
  }
  const task = () => record("할 일 시험")?.querySelector('input[type="checkbox"]');
  await click(task, "task complete");
  await ready();
  await wait(() => task()?.checked, "task completion");
  const signOut = async label => {
    await choose("계정 관리");
    await choose(label);
    await wait(() => panel.querySelector('input[name="login"]'), "signed out");
  };
  await signOut("이 기기에서 로그아웃");
  await fill("login", user);
  await fill("password", "sim-only-" + user);
  await choose("로그인");
  await ready();
  await click(() => record("메모 시험")?.querySelector("button"), "reopen note");
  await wait(() => panel.querySelector('[name="content"]')?.value === "아이폰 기록", "restored body");
  await choose("메모 삭제");
  await choose("삭제 확인");
  await ready();
  await wait(() => !record("메모 시험"), "deleted note");
  await choose("일정");
  await wait(() => record("일정 시험")?.querySelector("time")?.textContent === "2027-03-22 09:30 – 10:45", "time range");
  await choose("할 일");
  await wait(() => task()?.checked, "restored completion");
  await signOut("모든 기기에서 로그아웃");
  const invited = "invite_" + runId;
  await somaSignup(panel, "초대 코드로 가입");
  await fill("login", invited);
  await fill("invite", "a1".repeat(32));
  await fill("email", invited + "@example.test");
  await fill("password", "sim-only-" + invited);
  await fill("confirm", "sim-only-" + invited);
  await choose("초대로 가입하기");
  await ready();
  if (record("다른 기기의 메모")) throw new FlowFailure("different account workspace");
  await choose("계정 관리");
  await wait(() => panel.textContent.includes("이메일 미인증")
    && panel.querySelector('input[name="email"]')?.value === invited + "@example.test", "pending email");
  await choose("인증 코드 받기");
  await fill("code", "135790");
  await choose("이메일 인증하기");
  await wait(() => panel.textContent.includes("이메일 인증 완료")
    && panel.textContent.includes(invited + "@example.test"), "linked email");
  await choose("이 기기에서 로그아웃");
  await wait(() => panel.querySelector('input[name="login"]'), "invited account signed out");
  await choose("기기 기록");
  await wait(() => !panel.open, "end fixture");
}

try {
  await ({somaLanding, somaEmail, somaInvite, somaDevice, soma, records, planning, overview,
    projects, notificationTime, createDeadline, completeDeadline})[flow]();
  return flow;
} catch (error) {
  const reason = error instanceof FlowFailure ? error.message : "script error";
  const toggle = notificationToggle();
  const status = toggle ? `enabled=${toggle.checked} disabled=${toggle.disabled}` : "toggle=absent";
  const rows = document.querySelectorAll("[data-task-row-id]").length;
  const alerts = document.querySelectorAll('[role="alert"]').length;
  return { failure: `step=${step} reason=${reason} ${status} rows=${rows} alerts=${alerts}` };
}
