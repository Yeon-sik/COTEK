import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import type { Transport } from "./model";
import { WorkspacePanel } from "./WorkspacePanel";
import { WorkspaceSync } from "./sync";
import * as native from "./native";

vi.mock("./native", () => ({
  requestLink: vi.fn(),
  confirmLink: vi.fn(),
}));

const profile = { account: "test-owner", login: "test", nonce: "test-nonce", expires: "2030-01-02T00:00:00Z" };

describe("SOMA account email verification", () => {
  it("allows replacing an unverified address and confirms only the latest ticket for this session", async () => {
    const sync = new WorkspaceSync(profile.account, {
      load: async () => null,
      pull: async cursor => ({ cursor, changes: [], more: false }),
      persist: vi.fn(async () => 1),
      push: vi.fn(),
    });
    await sync.start();
    const email = "new@example.test";
    const verified = { ...profile, email, emailVerified: true };
    const onVerified = vi.fn();
    const props = { sync, onVerified, onLogout: vi.fn() };
    const challenge = "a".repeat(64);
    vi.mocked(native.requestLink).mockRejectedValueOnce("mail_unavailable")
      .mockResolvedValueOnce({ challenge: "b".repeat(64), expiresIn: 600 })
      .mockResolvedValueOnce({ challenge, expiresIn: 600 });
    vi.mocked(native.confirmLink).mockRejectedValueOnce("verification").mockResolvedValueOnce(verified);
    let screen!: ReactTestRenderer;
    act(() => { screen = create(<WorkspacePanel {...props} profile={profile} />); });
    const field = (name: string) => screen.root.findByProps({ name });
    async function submit(code = "") {
      const data = new FormData();
      data.set("code", code);
      vi.stubGlobal("FormData", vi.fn(function () { return data; }));
      try {
        await act(async () => screen.root.findByType("form").props.onSubmit({ preventDefault() {} }));
      } finally { vi.unstubAllGlobals(); }
    }
    try {
      act(() => screen.root.findByProps({ "aria-label": "계정 관리" }).props.onClick());
      expect(field("email").props.value).toBe("");
      expect(screen.root.findByType("h3").children.join("")).toBe("이메일 미등록");
      act(() => screen.root.findByProps({ "aria-label": "계정 관리" }).props.onClick());
      const pending = { ...profile, email: "pending@example.test", emailVerified: false };
      act(() => screen.update(<WorkspacePanel {...props} profile={pending} />));
      act(() => screen.root.findByProps({ "aria-label": "계정 관리" }).props.onClick());
      expect(field("email").props.value).toBe(pending.email);
      expect(screen.root.findByType("h3").children.join("")).toBe("이메일 미인증");
      await submit();
      expect(screen.root.findByProps({ role: "alert" }).children.join("")).toContain("인증 메일");
      expect(screen.root.findAllByProps({ name: "code" })).toHaveLength(0);
      await submit();
      expect(field("email").props.readOnly).toBe(true);
      act(() => screen.root.findByProps({ children: "이메일 수정 또는 코드 다시 받기" }).props.onClick());
      expect(field("email").props.readOnly).toBe(false);
      act(() => field("email").props.onChange({ target: { value: " NEW@EXAMPLE.TEST " } }));
      await submit();
      expect(native.requestLink).toHaveBeenLastCalledWith(profile.nonce, email);
      await submit("abc");
      expect(native.confirmLink).not.toHaveBeenCalled();
      await submit("000001");
      expect(onVerified).not.toHaveBeenCalled();
      expect(screen.root.findByProps({ role: "alert" }).children.join("")).toContain("인증 코드");
      await submit("012345");
      expect(native.confirmLink).toHaveBeenLastCalledWith(profile.nonce, email, challenge, "012345");
      expect(onVerified).toHaveBeenCalledWith(verified);
      act(() => screen.update(<WorkspacePanel {...props} profile={verified} />));
      expect(screen.root.findAllByType("form")).toHaveLength(0);
      expect(screen.root.findByProps({ children: "이메일 인증 완료" })).toBeDefined();
    } finally {
      act(() => screen.unmount());
      sync.stop();
    }
  });
});

describe("SOMA drafts", () => {
  it.each(["expired", "storage"] as const)("keeps the draft when %s interrupts the editor", async failure => {
    const io: Transport = {
      load: async () => null,
      pull: async cursor => ({ cursor, changes: [], more: false }),
      persist: vi.fn(async () => { throw "storage"; }),
      push: vi.fn(async () => { throw new Error("unexpected upload"); }),
    };
    const sync = new WorkspaceSync(profile.account, io);
    await sync.start();
    let screen!: ReactTestRenderer;
    act(() => { screen = create(<WorkspacePanel profile={profile} sync={sync} onLogout={vi.fn()} onVerified={vi.fn()} />); });
    const button = (label: string) => {
      const result = screen.root.findAllByType("button").find(node =>
        node.children.filter(child => typeof child === "string").join("").trim() === label);
      if (!result) throw new Error("Missing " + label);
      return result;
    };
    try {
      act(() => button("메모 추가").props.onClick());
      const content = () => screen.root.findByProps({ name: "content" });
      act(() => content().props.onChange({ target: { value: "저장 전 작성 중인 글" } }));
      await act(async () => {
        if (failure === "expired") {
          io.pull = async () => { throw "expired"; };
          await sync.sync();
        } else {
          screen.root.findByType("form").props.onSubmit({ preventDefault() {} });
          await vi.waitFor(() => expect(sync.snapshot().phase).toBe("storage"), { interval: 5 });
        }
      });
      expect(content().props.value).toBe("저장 전 작성 중인 글");
      expect(button("저장").props.disabled).toBe(true);
      expect(screen.root.findByProps({ role: "alert" }).children.join("")).toContain("복사");
      expect(io.push).not.toHaveBeenCalled();
      act(() => button("목록").props.onClick());
      act(() => button("취소").props.onClick());
      expect(content().props.value).toBe("저장 전 작성 중인 글");
      act(() => button("목록").props.onClick());
      act(() => button("변경 버리기").props.onClick());
      expect(screen.root.findAllByProps({ name: "content" })).toHaveLength(0);
      expect(button("이 기기에서 로그아웃")).toBeDefined();
      expect(sync.snapshot().data.pending).toHaveLength(0);
    } finally {
      act(() => screen.unmount());
      sync.stop();
    }
  });
});
