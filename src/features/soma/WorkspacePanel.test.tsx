import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import type { Transport } from "./model";
import { WorkspacePanel } from "./WorkspacePanel";
import { WorkspaceSync } from "./sync";

const profile = { account: "test-owner", login: "test", nonce: "test-nonce", expires: "2030-01-02T00:00:00Z" };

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
    act(() => { screen = create(<WorkspacePanel profile={profile} sync={sync} onLogout={vi.fn()} />); });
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
