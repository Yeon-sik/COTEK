import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectedHost } from "./SomaHost";
import { useSoma } from "./access";
import * as native from "./native";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("./native", () => ({
  profile: vi.fn(async () => null),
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
    await act(async () => { renderer = create(<ConnectedHost><Entry /></ConnectedHost>); });
    click("SOMA 로그인");
    click("계정 만들기");
  });
  afterEach(() => {
    act(() => renderer.unmount());
    vi.unstubAllGlobals();
  });

  it("only requests mail for a valid address and handles a failed delivery", async () => {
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
