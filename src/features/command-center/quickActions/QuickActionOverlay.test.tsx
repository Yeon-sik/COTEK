import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuickActionOverlay } from "./QuickActionOverlay";

let renderer: ReactTestRenderer;
afterEach(() => {
  act(() => renderer?.unmount());
  vi.unstubAllGlobals();
});

function renderOverlay(platform: string) {
  vi.stubGlobal("window", { __PERSONAL_OS_TARGET__: platform });
  const onClose = vi.fn();
  const onAddTask = vi.fn();
  const onAddNote = vi.fn();
  act(() => {
    renderer = create(<QuickActionOverlay selectedDate="2026-10-23" onAddTask={onAddTask}
      onAddNote={onAddNote} onClose={onClose} />);
  });
  return {
    onClose, onAddTask, onAddNote,
    field: (label: string) => renderer.root.findByProps({ "aria-label": label }),
    changeTab: (tab: number) => act(() => renderer.root.findAllByProps({ role: "tab" })[tab].props.onClick()),
    submit: () => act(() => renderer.root.findByType("form").props.onSubmit({ preventDefault: vi.fn() })),
  };
}

describe("dated quick actions", () => {
  it("keeps composing Korean text, ignores IME Escape, and retains drafts across tabs", () => {
    const { onAddTask, onClose, changeTab, field, submit } = renderOverlay("android");
    const task = () => field("추가할 할 일");
    const dialog = () => renderer.root.findByProps({ role: "dialog" });
    act(() => task().props.onChange({ target: { value: "완성할 한글" } }));
    const preventDefault = vi.fn();
    dialog().props.onKeyDown({ key: "Escape", nativeEvent: { isComposing: true }, preventDefault });
    expect(onClose).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
    task().props.onKeyDown({ key: "Enter", nativeEvent: { isComposing: true }, preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(onAddTask).not.toHaveBeenCalled();
    changeTab(1);
    const title = () => field("메모 제목");
    act(() => title().props.onChange({ target: { value: "메모 초안" } }));
    title().props.onKeyDown({ key: "Enter", nativeEvent: { keyCode: 229 }, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(2);
    changeTab(0);
    expect(task().props.value).toBe("완성할 한글");
    task().props.onKeyDown({ key: "Enter", nativeEvent: { isComposing: false }, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(2);
    submit();
    expect(onAddTask).toHaveBeenCalledExactlyOnceWith("완성할 한글", null, null, "2026-10-23", undefined);
    expect(task().props.value).toBe("");
    changeTab(1);
    expect(title().props.value).toBe("메모 초안");
    dialog().props.onKeyDown({ key: "Escape", nativeEvent: { isComposing: false }, preventDefault });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each(["ios", "android", "windows"])("respects %s memo newline and explicit submit", platform => {
    const { onAddNote, changeTab, field, submit } = renderOverlay(platform);
    changeTab(1);
    const body = () => field("메모 내용");
    const draft = "한글\n메모";
    act(() => body().props.onChange({ target: { value: draft } }));
    const preventDefault = vi.fn();
    const press = (isComposing: boolean, shiftKey: boolean) => act(() => {
      body().props.onKeyDown({ key: "Enter", shiftKey, nativeEvent: { isComposing }, preventDefault });
    });
    press(true, false);
    press(false, true);
    expect(preventDefault).not.toHaveBeenCalled();
    expect(onAddNote).not.toHaveBeenCalled();
    press(false, false);
    if (platform !== "windows") {
      expect(preventDefault).not.toHaveBeenCalled();
      expect(onAddNote).not.toHaveBeenCalled();
      submit();
    }
    expect(onAddNote).toHaveBeenCalledExactlyOnceWith("2026-10-23", "", draft, undefined);
    expect(body().props.value).toBe("");
  });
});
