import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatLocalDate } from "@personal-os/domain/dates";
import { task } from "../home/testFixtures";
import { ChecklistPanel } from "./ChecklistPanel";

let renderer: ReactTestRenderer;
afterEach(() => {
  act(() => renderer?.unmount());
  vi.unstubAllGlobals();
});

function renderPanel(focusAddButton = vi.fn()) {
  const tasks = [
    task({ id: "a", text: "첫 작업", plannedDate: null }),
    task({ id: "excluded", text: "오늘 작업", plannedDate: formatLocalDate() }),
    task({ id: "b", text: "다음 작업", plannedDate: null }),
  ];
  const props = {
    tasks, onAdd: vi.fn(), onDelete: vi.fn(), onReorder: vi.fn(), onToggle: vi.fn(),
    onUpdateText: vi.fn(), onUpdateDetails: vi.fn(), onUpdatePlannedDate: vi.fn(), onUpdateSchedule: vi.fn(),
  };
  act(() => {
    renderer = create(<ChecklistPanel {...props} />, {
      createNodeMock: element => element.type === "button" && element.props["aria-label"] === "오늘 할 일 입력 열기"
        ? { focus: focusAddButton }
        : null,
    });
  });
  return props;
}

const control = (label: string) => renderer.root.findByProps({ "aria-label": label });

describe("checklist interactions", () => {
  it("returns focus to the add button only after submitting the draft, not on an empty blur", () => {
    const focusAddButton = vi.fn();
    renderPanel(focusAddButton);
    vi.stubGlobal("Node", class {});
    const open = () => act(() => control("오늘 할 일 입력 열기").props.onClick());
    open();
    act(() => renderer.root.findByType("form").props.onBlur({ relatedTarget: null }));
    expect(focusAddButton).not.toHaveBeenCalled();

    open();
    act(() => renderer.root.findByProps({ id: "task-draft" }).props.onChange({ target: { value: "저장할 작업" } }));
    act(() => renderer.root.findByType("form").props.onSubmit({ preventDefault: vi.fn() }));
    expect(renderer.root.findAllByType("form")).toHaveLength(0);
    expect(control("오늘 할 일 입력 열기").props.disabled).toBe(false);
    expect(focusAddButton).toHaveBeenCalledOnce();
  });

  it("keeps hidden draft controls out of Tab order and only submits a finished, nonempty deadline", () => {
    const { onAdd } = renderPanel();
    expect(renderer.root.findAllByType("form")).toHaveLength(0);
    act(() => control("오늘 할 일 입력 열기").props.onClick());
    act(() => renderer.root.findAllByType("button").find(node => node.children.includes("기한 내 할 일"))!.props.onClick());
    const draft = renderer.root.findByProps({ id: "task-draft" });
    const submit = () => act(() => renderer.root.findByType("form").props.onSubmit({ preventDefault: vi.fn() }));
    act(() => draft.props.onChange({ target: { value: "    " } }));
    expect(renderer.root.findByProps({ type: "submit" }).props.disabled).toBe(true);
    submit();
    act(() => draft.props.onChange({ target: { value: "  보고서 제출 " } }));
    for (const event of [{ isComposing: true, keyCode: 13 }, { isComposing: false, keyCode: 229 }]) {
      const preventDefault = vi.fn();
      act(() => draft.props.onKeyDown({ key: "Enter", nativeEvent: event, keyCode: event.keyCode, preventDefault }));
      expect(preventDefault).toHaveBeenCalledOnce();
    }
    expect(onAdd).not.toHaveBeenCalled();
    act(() => control("추가할 할 일 마감일").props.onChange({ target: { value: "2026-11-01" } }));
    act(() => control("추가할 할 일 마감 시간").props.onChange({ target: { value: "13:00" } }));
    expect(renderer.root.findByProps({ type: "submit" }).props.disabled).toBe(false);
    submit();
    expect(onAdd).toHaveBeenCalledExactlyOnceWith("보고서 제출", "2026-11-01", "13:00", null);
    expect(renderer.root.findAllByType("form")).toHaveLength(0);
  });

  it("commits only pointerup and cancels on interruption without disturbing IME Escape", () => {
    const listeners = new Map<string, (event?: unknown) => void>();
    vi.stubGlobal("window", {
      addEventListener: (name: string, handler: () => void) => listeners.set(name, handler),
      removeEventListener: (name: string) => listeners.delete(name),
    });
    const row = { dataset: { taskRowId: "b" }, getBoundingClientRect: () => ({ top: 100, height: 60 }) };
    vi.stubGlobal("document", { body: { style: { userSelect: "text" } }, elementFromPoint: () => ({ closest: () => row }) });
    const { onReorder } = renderPanel();
    function start() {
      act(() => control("첫 작업 순서 변경").props.onPointerDown({ button: 0, preventDefault: vi.fn() }));
      act(() => listeners.get("pointermove")?.({ clientX: 30, clientY: 150, preventDefault: vi.fn() }));
    }
    for (const name of ["pointercancel", "blur", "keydown"]) {
      start();
      act(() => listeners.get(name)?.({ key: "Escape", preventDefault: vi.fn() }));
      expect(listeners.size).toBe(0);
      expect(document.body.style.userSelect).toBe("text");
      expect(onReorder).not.toHaveBeenCalled();
    }
    start();
    const preventDefault = vi.fn();
    act(() => listeners.get("keydown")?.({ key: "Escape", isComposing: true, preventDefault }));
    expect(preventDefault).not.toHaveBeenCalled();
    act(() => listeners.get("pointerup")?.());
    expect(onReorder).toHaveBeenCalledExactlyOnceWith("a", "b", "after");
  });

  it("moves by keyboard inside the visible group, limits boundaries and announces the actual new position", () => {
    const props = renderPanel();
    const trigger = { isConnected: true, focus: vi.fn() };
    const key = (key: string) => act(() => control("첫 작업 순서 변경").props.onKeyDown({
      key, nativeEvent: {}, currentTarget: trigger, preventDefault: vi.fn(),
    }));
    key("ArrowUp");
    expect(props.onReorder).not.toHaveBeenCalled();
    key("ArrowDown");
    expect(props.onReorder).toHaveBeenCalledExactlyOnceWith("a", "b", "after");
    expect(JSON.stringify(renderer.toJSON())).not.toContain("번째로 이동했습니다.");
    act(() => renderer.update(<ChecklistPanel {...props} tasks={[...props.tasks].reverse()} />));
    expect(trigger.focus).toHaveBeenCalledOnce();
    const announcements = renderer.root.findAllByProps({ role: "status" }).flatMap(node => node.children);
    expect(announcements).toContain("첫 작업 · 2개 중 2번째로 이동했습니다.");
  });

  it("keeps the details open and focuses the same row when a move button becomes disabled", () => {
    const props = renderPanel();
    const row = () => renderer.root.findByProps({ "data-task-row-id": "b" });
    act(() => row().findByProps({ "aria-expanded": false }).props.onClick());
    expect(control("다음 작업 아래로 이동").props.disabled).toBe(true);
    const focus = vi.fn();
    const trigger = { isConnected: true, disabled: false, closest: () => ({ querySelector: () => ({ focus }) }) };
    act(() => control("다음 작업 위로 이동").props.onClick({ currentTarget: trigger }));
    expect(props.onReorder).toHaveBeenCalledExactlyOnceWith("b", "a", "before");
    trigger.disabled = true;
    act(() => renderer.update(<ChecklistPanel {...props} tasks={[...props.tasks].reverse()} />));
    expect(control("다음 작업 위로 이동").props.disabled).toBe(true);
    expect(focus).toHaveBeenCalledOnce();
    act(() => row().findByType("textarea").props.onChange({ target: { value: "편집 중" } }));
    expect(control("다음 작업 순서 변경").props.disabled).toBe(true);
    expect(row().findAllByProps({ "aria-label": "다음 작업 아래로 이동" })).toHaveLength(0);
    expect(row().findByType("textarea").props.value).toBe("편집 중");
  });
});
