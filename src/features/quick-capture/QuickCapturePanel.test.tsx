import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuickCapturePanel } from "./QuickCapturePanel";
import type { QuickCaptureMode } from "./quickCaptureParser";
import { useQuickCapture } from "./useQuickCapture";

let renderer: ReactTestRenderer;
afterEach(() => {
  act(() => renderer?.unmount());
  vi.unstubAllGlobals();
});

function renderPanel(platform = "windows") {
  class FocusTarget { isConnected = true; focus = vi.fn(); }
  const opener = new FocusTarget();
  const input = new FocusTarget();
  vi.stubGlobal("HTMLElement", FocusTarget);
  vi.stubGlobal("document", { activeElement: opener });
  vi.stubGlobal("window", {
    __PERSONAL_OS_TARGET__: platform,
    requestAnimationFrame: (run: () => void) => { run(); return 1; },
    cancelAnimationFrame: vi.fn(),
  });
  const onClose = vi.fn();
  const onSave = vi.fn<(draft: string, mode: QuickCaptureMode) => Promise<boolean>>().mockResolvedValue(true);
  const panel = (isOpen: boolean, ready = true) => (
    <QuickCapturePanel isOpen={isOpen} ready={ready} mode="memo" onClose={onClose}
      onSave={onSave} onModeChange={vi.fn()}
      shortcutStatus={{ supported: false, registered: false, shortcut: "Alt+Space", error: null }} />
  );
  act(() => {
    renderer = create(panel(true), { createNodeMock: element => element.type === "textarea" ? input : null });
  });
  const key = (key: string, values = {}) => {
    const preventDefault = vi.fn();
    renderer.root.findByProps({ role: "dialog" }).props.onKeyDown({
      key, target: input, nativeEvent: { isComposing: false }, preventDefault, ...values,
    });
    return preventDefault;
  };
  return {
    input, opener, onClose, onSave, key,
    field: () => renderer.root.findByType("textarea"),
    save: () => renderer.root.findAllByType("button").at(-1)!,
    update: (isOpen: boolean, ready = true) => act(() => renderer.update(panel(isOpen, ready))),
  };
}

describe("quick capture keyboard and focus", () => {
  it("ignores composing keys and button Enter, reports validation and restores focus", async () => {
    const { input, opener, onSave, onClose, key, field, update } = renderPanel();
    expect(input.focus).toHaveBeenCalledOnce();
    for (const name of ["Enter", "Escape"]) {
      expect(key(name, { nativeEvent: { isComposing: true } })).not.toHaveBeenCalled();
      expect(key(name, { keyCode: 229 })).not.toHaveBeenCalled();
    }
    expect(key("Enter", { target: {} })).not.toHaveBeenCalled();
    expect(key("Enter", { shiftKey: true })).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    onSave.mockResolvedValueOnce(false);
    await act(async () => { key("Enter"); });
    expect(onSave).toHaveBeenCalledExactlyOnceWith("", "memo");
    expect(field().props["aria-invalid"]).toBe(true);
    const alert = renderer.root.findByProps({ role: "alert" });
    expect(alert.children).toContain("입력 내용을 확인하세요.");
    expect(field().props["aria-describedby"].split(" ")).toContain(alert.props.id);
    expect(input.focus).toHaveBeenCalledTimes(2);
    key("Escape");
    expect(onClose).toHaveBeenCalledOnce();
    update(false);
    expect(opener.focus).toHaveBeenCalledOnce();
    expect(window.cancelAnimationFrame).toHaveBeenCalledWith(1);
  });

  it.each(["android", "ios"])("keeps multiline drafts on %s until explicit save succeeds", async platform => {
    const { field, onSave, key, update, save } = renderPanel(platform);
    const draft = "첫 줄\n둘째 줄";
    act(() => field().props.onChange({ target: { value: draft } }));
    expect(field().props.enterKeyHint).toBe("enter");
    expect(key("Enter")).not.toHaveBeenCalled();
    expect(key("Enter", { ctrlKey: true, nativeEvent: { isComposing: true } })).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    onSave.mockRejectedValueOnce(new Error("저장 실패"));
    await act(async () => { await save().props.onClick(); });
    expect(onSave).toHaveBeenCalledExactlyOnceWith(draft, "memo");
    expect(field().props.value).toBe(draft);
    expect(renderer.root.findByProps({ role: "alert" }).children).toContain("저장 실패");
    update(false);
    update(true);
    expect(field().props.value).toBe(draft);
    await act(async () => { key("Enter", { metaKey: true }); });
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(field().props.value).toBe("");
  });

  it("does not save before hydration or close and double-submit during a write", async () => {
    const { field, key, onClose, onSave, save, update } = renderPanel();
    update(true, false);
    expect(save().props.disabled).toBe(true);
    key("Enter");
    expect(onSave).not.toHaveBeenCalled();
    update(true);
    let resolve!: (ok: boolean) => void;
    onSave.mockReturnValueOnce(new Promise<boolean>(finish => { resolve = finish; }));
    act(() => { key("Enter"); key("Enter"); key("Escape"); });
    expect(onSave).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
    expect(field().props.readOnly).toBe(true);
    expect(save().props.disabled).toBe(true);
    await act(async () => { resolve(true); });
    expect(save().props.disabled).toBe(false);
  });

  it("opens with Ctrl+K only after composition ends", async () => {
    const events = new EventTarget();
    vi.stubGlobal("window", events);
    const options = { onOpenToday: vi.fn(), onAddTask: vi.fn(), onAddMemo: vi.fn() };
    function Harness() {
      return <span>{useQuickCapture(options).isOpen ? "open" : "closed"}</span>;
    }
    await act(async () => { renderer = create(<Harness />); });
    const press = (isComposing: boolean) => {
      const event = Object.assign(new Event("keydown", { cancelable: true }), { ctrlKey: true, key: "k", isComposing });
      act(() => { events.dispatchEvent(event); });
      return event.defaultPrevented;
    };
    expect(press(true)).toBe(false);
    expect(renderer.root.findByType("span").children).toEqual(["closed"]);
    expect(press(false)).toBe(true);
    expect(renderer.root.findByType("span").children).toEqual(["open"]);
  });
});
