import type { ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { entity } from "../home/testFixtures";
import { MemoPanel } from "./MemoPanel";
import * as notes from "./noteService";

let renderer: ReactTestRenderer;
afterEach(() => {
  act(() => renderer.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const first = { ...entity, id: "a", title: "회의 기록", content: "첫 메모" };
  const second = { ...entity, id: "b", title: "Plan", content: "**두 번째** 문장" };
  const props = {
    notes: [first, second], selectedNote: first, selectedNoteId: first.id, isLoading: false,
    onSelect: vi.fn(), onCreate: vi.fn(), onDelete: vi.fn(), onChangeTitle: vi.fn(), onChangeContent: vi.fn(),
  };
  const editors: { innerHTML: string; focus: () => void }[] = [];
  act(() => {
    renderer = create(<MemoPanel {...props} />, {
      createNodeMock: element => {
        if (!element.props.contentEditable) return null;
        const editor = { innerHTML: "", focus: vi.fn() };
        editors.push(editor);
        return editor;
      },
    });
  });
  const update = (next: Partial<ComponentProps<typeof MemoPanel>>) => {
    act(() => renderer.update(<MemoPanel {...props} {...next} />));
  };
  const field = (label: string) => renderer.root.findByProps({ "aria-label": label });
  const body = () => field("메모 내용").props;
  return { props, first, second, editors, field, body, update };
}

describe("MemoPanel", () => {
  it("searches titles and rendered text without switching the active editor", () => {
    const { props, editors, field } = setup();
    const search = (value: string) => act(() => field("메모 검색").props.onChange({ target: { value } }));
    const rows = () => field("메모 목록").findAllByType("button").filter(node => node.props["data-note-id"]);
    search(" pLaN ");
    expect(rows().map(row => row.props["data-note-id"])).toEqual(["b"]);
    search("두 번째 문장");
    expect(rows()).toHaveLength(1);
    expect(field("메모 제목").props.value).toBe("회의 기록");
    expect(props.onSelect).not.toHaveBeenCalled();
    act(() => rows()[0].props.onClick());
    expect(props.onSelect).toHaveBeenCalledWith("b");
    search("없는 메모");
    expect(rows()).toHaveLength(0);
    act(() => field("메모 목록").findByType("button").props.onClick());
    expect(rows()).toHaveLength(2);
    search("없는 메모");
    act(() => field("메모 추가").props.onClick());
    expect(props.onCreate).toHaveBeenCalledOnce();
    expect(field("메모 검색").props.value).toBe("");
    act(() => field("메모 제목").props.onChange({ target: { value: "수정된 제목" } }));
    expect(props.onChangeTitle).toHaveBeenCalledWith("수정된 제목");
    expect(editors).toHaveLength(1);
    expect(props.onChangeContent).not.toHaveBeenCalled();
    expect(props.onDelete).not.toHaveBeenCalled();
  });

  it("requires confirmation for the exact row and restores focus on cancel or Escape", () => {
    const { props, field, second, update } = setup();
    const focus = vi.fn();
    const ask = () => act(() => renderer.root.findAllByProps({ "aria-label": "메모 삭제" })[1]
      .props.onClick({ currentTarget: { focus } }));
    ask();
    act(() => field("메모 삭제 확인").props.onKeyDown({ key: "Escape", preventDefault: vi.fn() }));
    ask();
    act(() => field("메모 삭제 확인").findAllByType("button")[0].props.onClick());
    expect(focus).toHaveBeenCalledTimes(2);
    ask();
    update({ notes: [props.notes[0], { ...second, updatedAt: "2026-11-07T10:00:00.000Z" }] });
    expect(renderer.root.findAllByProps({ "aria-label": "메모 삭제 확정" })).toHaveLength(0);
    expect(props.onDelete).not.toHaveBeenCalled();
    ask();
    act(() => field("메모 삭제 확정").props.onClick());
    expect(props.onDelete).toHaveBeenCalledExactlyOnceWith("b");
    expect(props.onSelect).not.toHaveBeenCalled();
  });

  it("keeps Korean composition and the browser's markup across an update and a save echo", () => {
    const { body, editors, props, update, first } = setup();
    const serialize = vi.spyOn(notes, "serializeNoteEditorHtmlToMarkdown").mockReturnValue("**완성**");
    act(() => body().onCompositionStart());
    editors[0].innerHTML = "<div>완ㅅ</div>";
    act(() => {
      body().onInput({ nativeEvent: {} });
      body().onBlur();
      body().onKeyDown({ ctrlKey: true, key: "b", nativeEvent: {} });
    });
    update({ selectedNote: { ...first, content: "원격 변경" } });
    expect(editors[0].innerHTML).toBe("<div>완ㅅ</div>");
    expect(serialize).not.toHaveBeenCalled();
    const markup = "<div><b>완성</b></div>";
    editors[0].innerHTML = markup;
    act(() => {
      body().onCompositionEnd();
      body().onInput({ nativeEvent: {} });
      body().onBlur();
    });
    expect(props.onChangeContent).toHaveBeenCalledExactlyOnceWith("**완성**");
    update({ selectedNote: { ...first, content: "**완성**" } });
    expect(editors[0].innerHTML).toBe(markup);
    update({ selectedNote: { ...first, content: "다른 기기" } });
    expect(editors[0].innerHTML).toBe(notes.renderNoteContentHtml("다른 기기"));
    update({ selectedNote: { ...first, content: "**완성**" } });
    expect(editors[0].innerHTML).toBe(notes.renderNoteContentHtml("**완성**"));
  });

  it("applies a deferred external edit if the composition was cancelled", () => {
    const { body, editors, props, first, update } = setup();
    act(() => body().onCompositionStart());
    update({ selectedNote: { ...first, content: "다른 기기" } });
    act(() => body().onCompositionEnd());
    expect(editors[0].innerHTML).toBe(notes.renderNoteContentHtml("다른 기기"));
    expect(props.onChangeContent).not.toHaveBeenCalled();
  });

  it("isolates a new note's DOM and composition from late events on the previous note", () => {
    const { body, editors, props, second, update } = setup();
    vi.spyOn(notes, "serializeNoteEditorHtmlToMarkdown").mockReturnValue("새 본문");
    const old = body();
    act(() => old.onCompositionStart());
    editors[0].innerHTML = "이전 메모 작성 중";
    update({ selectedNote: second, selectedNoteId: second.id });
    expect(editors).toHaveLength(2);
    expect(editors[1].innerHTML).toBe(notes.renderNoteContentHtml(second.content));
    act(() => body().onCompositionStart());
    editors[1].innerHTML = "새 본문";
    act(() => {
      old.onCompositionEnd();
      old.onInput({ nativeEvent: {} });
      body().onInput({ nativeEvent: {} });
    });
    expect(props.onChangeContent).not.toHaveBeenCalled();
    act(() => body().onCompositionEnd());
    expect(props.onChangeContent).toHaveBeenCalledExactlyOnceWith("새 본문");
  });

  it("retains formatting shortcuts and ignores composing key events", () => {
    const { body, editors, field, props } = setup();
    vi.spyOn(notes, "serializeNoteEditorHtmlToMarkdown").mockReturnValue("**첫 메모**");
    const execCommand = vi.fn(() => { editors[0].innerHTML = "<div><b>첫 메모</b></div>"; });
    vi.stubGlobal("document", { execCommand });
    const preventDefault = vi.fn();
    act(() => body().onKeyDown({ metaKey: true, key: "b", nativeEvent: { isComposing: true }, preventDefault }));
    expect(execCommand).not.toHaveBeenCalled();
    act(() => body().onKeyDown({ ctrlKey: true, key: "b", nativeEvent: {}, preventDefault }));
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(execCommand).toHaveBeenCalledWith("bold");
    expect(props.onChangeContent).toHaveBeenCalledExactlyOnceWith("**첫 메모**");
    act(() => field("기울임").props.onClick());
    expect(execCommand).toHaveBeenCalledWith("italic");
  });
});
