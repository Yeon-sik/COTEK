import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectedHost } from "./SomaHost";
import { useSoma } from "./access";
import * as native from "./native";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("./native", () => ({
  profile: vi.fn(async () => null),
  options: vi.fn(),
  requestCode: vi.fn(),
  invite: vi.fn(),
  login: vi.fn(),
}));

function Entry() {
  const access = useSoma();
  return <button type="button" onClick={access?.open}>SOMA 로그인</button>;
}

const email = "name@example.test";
const password = "fixture-passphrase";
const receipt = { challenge: "a".repeat(64), expiresIn: 600 };

describe("SOMA registration", () => {
  let renderer: ReactTestRenderer;
  const input = (name: string) => renderer.root.findByProps({ name });
  const buttons = () => renderer.root.findAllByType("button");
  function click(label: string) {
    const btn = buttons().find(node => node.children.filter(child => typeof child === "string").join("").trim() === label);
    if (!btn) throw new Error("Missing button " + label);
    act(() => btn.props.onClick());
  }
  async function submit(fields: Record<string,string> = {}) {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    vi.stubGlobal("FormData", vi.fn(function () { return data; }));
    try {
      await act(async () => renderer.root.findByType("form").props.onSubmit({ preventDefault() {} }));
    } finally { vi.unstubAllGlobals(); }
  }
  function address(value: string) {
    act(() => input("login").props.onChange({ target: { value } }));
  }
  beforeEach(async () => {
    vi.resetAllMocks();
    vi.mocked(native.profile).mockResolvedValue(null);
    vi.mocked(native.options).mockResolvedValue({ invite: true, email: true });
    await act(async () => { renderer = create(<ConnectedHost><Entry /></ConnectedHost>); });
    expect(renderer.root.findByType("h1").children.join("")).toBe("SOMA 로그인");
  });
  afterEach(() => {
    act(() => renderer.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each(["login", "email", "invite"])("opens device records from %s without signing up", step => {
    if (step !== "login") click("계정 만들기");
    if (step === "invite") click("초대 코드로 가입");
    click("아이디 없이 사용");
    expect(renderer.root.findAllByType("form")).toHaveLength(0);
    expect(native.login).not.toHaveBeenCalled();
    expect(native.invite).not.toHaveBeenCalled();
    expect(native.requestCode).not.toHaveBeenCalled();
    click("SOMA 로그인");
    expect(input("login").props.value).toBe("");
    expect(input("password").props.autoComplete).toBe("current-password");
  });

  async function reopen() {
    click("아이디 없이 사용");
    await act(async () => { click("SOMA 로그인"); });
    click("계정 만들기");
  }
  const methods = () => renderer.root.findAllByProps({ "aria-label": "가입 방식" });

  it.each([
    ["the server offers invitations only", () => Promise.resolve({ invite: true, email: false })],
    ["an older server has no such route", () => Promise.reject("unavailable")],
    ["nothing is offered", () => Promise.resolve({ invite: false, email: false })],
  ])("asks for an invitation, never open signup, when %s", async (_, reply) => {
    vi.mocked(native.options).mockImplementation(reply);
    await reopen();
    expect(input("invite").props.autoComplete).toBe("off");
    expect(input("email").props.required).toBeFalsy();
    expect(methods()).toHaveLength(0);
    expect(native.requestCode).not.toHaveBeenCalled();
  });

  it("uses an answer that arrives after the signup form was opened", async () => {
    let answer!: (offered: { invite: boolean; email: boolean }) => void;
    vi.mocked(native.options).mockReturnValue(new Promise(resolve => { answer = resolve; }));
    await reopen();
    expect(methods()).toHaveLength(0);
    await act(async () => answer({ invite: true, email: true }));
    expect(methods()).toHaveLength(1);
    expect(input("invite").props.autoComplete).toBe("off");
  });

  it("opens email signup alone after launch and explains a method closed meanwhile", async () => {
    vi.mocked(native.options).mockResolvedValue({ invite: false, email: true });
    await reopen();
    expect(renderer.root.findAllByProps({ name: "invite" })).toHaveLength(0);
    expect(methods()).toHaveLength(0);
    address(email);
    vi.mocked(native.requestCode).mockRejectedValueOnce("signup_closed");
    await submit();
    expect(renderer.root.findByProps({ role: "alert" }).children.join("")).toContain("로그인하세요");
  });

  it("reveals only the requested field, and clears it when opening help", () => {
    expect(input("login").props.autoComplete).toBe("username");
    const reveal = renderer.root.findByProps({ "aria-label": "비밀번호 표시" });
    act(() => reveal.props.onClick());
    expect(input("password").props.type).toBe("text");
    click("로그인 도움말");
    expect(renderer.root.findAllByType("input")).toHaveLength(0);
    act(() => renderer.root.findByProps({ "aria-label": "이전 화면" }).props.onClick());
    expect(input("password").props.type).toBe("password");
  });

  it.each([
    ["credentials", "비밀번호를 확인"], ["slow_down", "요청이 너무 많습니다"],
    ["provider", "인증 서버"], ["unavailable", "인터넷 연결"], ["expired", "다시 로그인"],
    ["private error payload", "요청을 완료하지 못했습니다"],
  ])("reports %s safely in the form", async (reason, message) => {
    address("Soma_User");
    vi.mocked(native.login).mockRejectedValueOnce(reason);
    await submit({ password });
    expect(native.login).toHaveBeenCalledWith("soma_user", password, undefined);
    const alert = renderer.root.findByProps({ role: "alert" }).children.join("");
    expect(alert).toContain(message);
    expect(alert).not.toContain(reason);
    expect(alert).not.toContain(password);
  });

  it("ignores duplicate requests and a late mail response after changing method", async () => {
    let resolve!: (value: typeof receipt) => void;
    vi.mocked(native.requestCode).mockReturnValueOnce(new Promise(done => { resolve = done; }));
    click("계정 만들기");
    address(email);
    const data = new FormData();
    vi.stubGlobal("FormData", vi.fn(function () { return data; }));
    act(() => { void renderer.root.findByType("form").props.onSubmit({ preventDefault() {} }); });
    vi.unstubAllGlobals();
    expect(renderer.root.findByType("form").props["aria-busy"]).toBe(true);
    await submit();
    expect(native.requestCode).toHaveBeenCalledTimes(1);
    click("초대 코드로 가입");
    await act(async () => resolve(receipt));
    expect(input("invite").props.autoComplete).toBe("off");
    expect(renderer.root.findAllByProps({ name: "code" })).toHaveLength(0);
  });

  it("does not submit an expired challenge or reuse the first receipt", async () => {
    vi.useFakeTimers();
    click("계정 만들기");
    address(email);
    vi.mocked(native.requestCode).mockResolvedValueOnce({ ...receipt, expiresIn: 1 })
      .mockResolvedValueOnce({ ...receipt, challenge: "c".repeat(64) });
    await submit();
    act(() => { vi.advanceTimersByTime(1100); });
    const fields = { code: "001234", password, confirm: password };
    await submit(fields);
    expect(native.login).not.toHaveBeenCalled();
    expect(renderer.root.findByProps({ role: "alert" }).children.join("")).toContain("만료");
    click("이메일 수정 또는 코드 다시 받기");
    await submit();
    vi.mocked(native.login).mockRejectedValueOnce("verification");
    await submit(fields);
    expect(native.login).toHaveBeenCalledWith(email, password, { challenge: "c".repeat(64), code: fields.code });
  });

  it("only requests mail for a valid address and handles a failed delivery", async () => {
    click("계정 만들기");
    address("alias@id.soma.invalid");
    await submit();
    expect(native.requestCode).not.toHaveBeenCalled();
    address(email);
    vi.mocked(native.requestCode).mockRejectedValueOnce("mail_unavailable");
    await submit();
    expect(native.requestCode).toHaveBeenCalledWith(email);
    expect(renderer.root.findByProps({ role: "alert" }).children.join("")).toContain("인증 메일");
    expect(renderer.root.findAllByProps({ name: "code" })).toHaveLength(0);
    expect(native.login).not.toHaveBeenCalled();
  });

  it("keeps invitation credentials separate from the email signup flow", async () => {
    click("계정 만들기");
    address(email);
    click("초대 코드로 가입");
    expect(input("invite").props.type).toBe("password");
    expect(input("email").props.required).toBeFalsy();
    const invite = "b".repeat(64);
    const form = { login: "New_User", password, confirm: password, invite };
    await submit({ ...form, login: "a" });
    await submit({ ...form, confirm: "different" });
    await submit({ ...form, invite: "123456" });
    await submit({ ...form, email: "alias@id.soma.invalid" });
    expect(native.invite).not.toHaveBeenCalled();
    vi.mocked(native.invite).mockRejectedValueOnce("invitation").mockRejectedValueOnce("login_taken");
    await submit(form);
    expect(native.invite).toHaveBeenCalledWith("new_user", password, invite, null);
    expect(renderer.root.findByProps({ role: "alert" }).children.join("")).toContain("초대 코드");
    await submit({ ...form, email: " NAME@EXAMPLE.TEST " });
    expect(native.invite).toHaveBeenLastCalledWith("new_user", password, invite, email);
    expect(renderer.root.findByProps({ role: "alert" }).children.join("")).toContain("아이디");
    expect(native.requestCode).not.toHaveBeenCalled();
    expect(native.login).not.toHaveBeenCalled();
    click("이메일로 가입");
    expect(input("login").props.value).toBe(email);
    expect(renderer.root.findAllByProps({ name: "invite" })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ name: "password" })).toHaveLength(0);
  });

  it("binds the verified address to the challenge and rejects incomplete forms", async () => {
    click("계정 만들기");
    address(" NAME@Example.Test ");
    vi.mocked(native.requestCode).mockResolvedValueOnce(receipt);
    expect(renderer.root.findAllByProps({ name: "password" })).toHaveLength(0);
    await submit();
    expect(input("login").props.value).toBe(email);
    expect(input("login").props.readOnly).toBe(true);
    expect(input("code").props.autoComplete).toBe("one-time-code");
    await submit({ password, confirm: password, code: "123" });
    await submit({ password, confirm: "different", code: "001234" });
    expect(native.login).not.toHaveBeenCalled();
    vi.mocked(native.login).mockRejectedValueOnce("verification");
    await submit({ password, confirm: password, code: "001234" });
    expect(native.login).toHaveBeenCalledWith(email, password, { challenge: receipt.challenge, code: "001234" });
    expect(renderer.root.findByProps({ role: "alert" }).children.join("")).toContain("인증 코드");
    click("이메일 수정 또는 코드 다시 받기");
    expect(input("login").props.readOnly).toBe(false);
    expect(renderer.root.findAllByProps({ name: "code" })).toHaveLength(0);
    click("이미 계정이 있어요");
    vi.mocked(native.login).mockRejectedValueOnce("credentials");
    await submit({ password });
    expect(native.login).toHaveBeenLastCalledWith(email, password, undefined);
    expect(native.requestCode).toHaveBeenCalledTimes(1);
  });
});
