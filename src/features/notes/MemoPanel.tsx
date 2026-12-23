import { Clock3, Plus, StickyNote, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Note } from "../../types";
import {
  getNoteDisplayTitle,
  getPlainTextFromNoteContent,
  renderNoteContentHtml,
  serializeNoteEditorHtmlToMarkdown,
} from "./noteService";

interface MemoPanelProps {
  notes: Note[];
  selectedNote: Note | null;
  selectedNoteId: string | null;
  isLoading: boolean;
  onCreate: () => void;
  onDelete: (noteId: string) => void;
  onSelect: (noteId: string) => void;
  onChangeTitle: (title: string) => void;
  onChangeContent: (content: string) => void;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function loadEditor(editor: HTMLDivElement, note: Note) {
  editor.innerHTML = renderNoteContentHtml(note.content) || "<div><br /></div>";
  return { noteId: note.id, content: note.content, html: editor.innerHTML, composing: false };
}

export function MemoPanel({
  notes,
  selectedNote,
  selectedNoteId,
  isLoading,
  onCreate,
  onDelete,
  onSelect,
  onChangeTitle,
  onChangeContent,
}: MemoPanelProps) {
  const [query, setQuery] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Pick<Note, "id" | "updatedAt"> | null>(null);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<ReturnType<typeof loadEditor> | null>(null);
  const term = query.trim().toLocaleLowerCase();
  const matches = term
    ? notes.filter(note => note.title.toLocaleLowerCase().includes(term)
        || getPlainTextFromNoteContent(note.content).toLocaleLowerCase().includes(term))
    : notes;

  useLayoutEffect(() => {
    setPendingDelete(null);
  }, [selectedNoteId, query, isLoading]);

  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!selectedNote || !editor) {
      sessionRef.current = null;
      return;
    }

    // A local save echoes Markdown, not the live browser markup and caret.
    const session = sessionRef.current;
    if (session?.noteId === selectedNote.id && (session.composing || session.content === selectedNote.content)) return;
    sessionRef.current = loadEditor(editor, selectedNote);
  }, [selectedNote?.id, selectedNote?.content, isLoading]);

  function syncEditorContent() {
    const editor = editorRef.current;
    const session = sessionRef.current;
    if (!selectedNote || !editor || !session || session.noteId !== selectedNote.id || session.composing) return;
    if (session.html === editor.innerHTML) return;

    session.html = editor.innerHTML;
    const nextContent = serializeNoteEditorHtmlToMarkdown(session.html);
    if (nextContent === session.content) return;
    session.content = nextContent;
    if (nextContent !== selectedNote.content) onChangeContent(nextContent);
  }

  function finishComposition() {
    const session = sessionRef.current;
    if (!selectedNote || !session?.composing || session.noteId !== selectedNote.id) return;
    session.composing = false;
    const previous = session.content;
    syncEditorContent();
    // A cancelled composition must not erase an update received while composing.
    if (editorRef.current && previous === session.content && previous !== selectedNote.content) {
      sessionRef.current = loadEditor(editorRef.current, selectedNote);
    }
  }

  function applyInlineFormat(command: "bold" | "italic") {
    if (!editorRef.current || sessionRef.current?.composing) {
      return;
    }

    editorRef.current.focus();
    document.execCommand(command);
    syncEditorContent();
  }

  function handleEditorKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (sessionRef.current?.composing || event.nativeEvent.isComposing || !(event.ctrlKey || event.metaKey)) {
      return;
    }

    const key = event.key.toLowerCase();

    if (key === "b") {
      event.preventDefault();
      applyInlineFormat("bold");
      return;
    }

    if (key === "i") {
      event.preventDefault();
      applyInlineFormat("italic");
    }
  }

  function cancelDelete() {
    setPendingDelete(null);
    deleteTrigger.current?.focus();
  }

  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-md border border-slate-300 bg-white dark:border-neutral-800 dark:bg-black">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200 px-3 dark:border-neutral-800">
        <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-900 dark:text-neutral-100">
          <StickyNote className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-300" aria-hidden="true" />
          <span className="truncate">메모</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-neutral-900 dark:text-neutral-300">
            {notes.length}
          </span>
        </div>
        <input
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          aria-label="메모 검색"
          placeholder="제목 또는 내용 검색"
          className="mx-2 h-9 min-w-0 max-w-sm flex-1 rounded-md border border-slate-300 bg-transparent px-2 text-sm dark:border-neutral-700 dark:text-neutral-100"
        />
        <button
          type="button"
          onClick={() => { setQuery(""); setPendingDelete(null); onCreate(); }}
          className="inline-flex h-10 w-11 shrink-0 items-center justify-center rounded-md bg-teal-700 text-white transition hover:bg-teal-800"
          title="메모 추가"
          aria-label="메모 추가"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {isLoading ? (
        <div className="m-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-4 text-sm text-slate-500 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-400">
          로컬 데이터를 불러오는 중입니다.
        </div>
      ) : notes.length === 0 ? (
        <div className="m-3 flex flex-1 items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-sm text-slate-500 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-400">
          아직 메모가 없습니다.
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="max-h-44 shrink-0 overflow-y-auto border-b border-slate-200 p-2 dark:border-neutral-800">
            <div role="group" aria-label="메모 목록" className="space-y-1.5">
              {!matches.length && (
                <div className="flex items-center justify-between gap-2 px-2 text-sm dark:text-neutral-200">
                  <span role="status">검색 결과가 없습니다.</span>
                  <button type="button" className="min-h-11 text-teal-700 dark:text-teal-300" onClick={() => setQuery("")}>
                    검색 지우기
                  </button>
                </div>
              )}
              {matches.map((note) => {
                const isSelected = note.id === selectedNoteId;
                const confirming = pendingDelete?.id === note.id && pendingDelete.updatedAt === note.updatedAt;

                return (
                  <div
                    key={note.id}
                    className={
                      isSelected
                        ? "group flex flex-wrap items-start gap-2 rounded-md border border-teal-200 bg-teal-50 px-2 py-2 dark:border-teal-800 dark:bg-teal-950/50"
                        : "group flex flex-wrap items-start gap-2 rounded-md border border-transparent px-2 py-2 transition hover:border-slate-200 hover:bg-slate-50 dark:hover:border-neutral-800 dark:hover:bg-neutral-900"
                    }
                  >
                    <button
                      type="button"
                      data-note-id={note.id}
                      aria-current={isSelected || undefined}
                      onClick={() => { setPendingDelete(null); onSelect(note.id); }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-xs font-semibold text-slate-900 dark:text-neutral-100">
                        {getNoteDisplayTitle(note)}
                      </div>
                      <div className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-500 dark:text-neutral-400">
                        {getPlainTextFromNoteContent(note.content) || "내용 없음"}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={event => {
                        deleteTrigger.current = event.currentTarget;
                        setPendingDelete({ id: note.id, updatedAt: note.updatedAt });
                      }}
                      aria-expanded={confirming}
                      className="os-memo-delete inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 opacity-0 transition hover:bg-red-50 hover:text-red-700 group-hover:opacity-100 focus-visible:opacity-100 dark:text-neutral-500 dark:hover:bg-red-950/50 dark:hover:text-red-300"
                      title="메모 삭제"
                      aria-label="메모 삭제"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {confirming && (
                      <div
                        role="group"
                        aria-label="메모 삭제 확인"
                        className="flex basis-full items-center gap-2 text-sm dark:text-neutral-100"
                        onKeyDown={event => {
                          if (event.key === "Escape") { event.preventDefault(); cancelDelete(); }
                        }}
                      >
                        <span className="min-w-0 flex-1 break-words">이 메모를 삭제할까요?</span>
                        <button type="button" autoFocus className="min-h-11 min-w-11" onClick={cancelDelete}>취소</button>
                        <button
                          type="button"
                          aria-label="메모 삭제 확정"
                          className="min-h-11 min-w-11 text-red-700 dark:text-red-300"
                          onClick={() => { setPendingDelete(null); onDelete(note.id); }}
                        >
                          삭제
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {selectedNote ? (
            <div key={selectedNote.id} className="flex min-h-0 flex-1 flex-col">
              <div className="border-b border-slate-200 px-3 py-2 dark:border-neutral-800">
                <input
                  value={selectedNote.title}
                  onChange={(event) => onChangeTitle(event.target.value)}
                  className="w-full border-0 bg-transparent text-sm font-semibold text-slate-950 placeholder:text-slate-400 focus:outline-none dark:text-neutral-50 dark:placeholder:text-neutral-500"
                  placeholder="메모 제목"
                  aria-label="메모 제목"
                />
                <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[10px] text-slate-500 dark:text-neutral-400">
                  <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{formatDate(selectedNote.updatedAt)}</span>
                </div>
              </div>
              <div className="border-b border-slate-200 px-3 py-2 dark:border-neutral-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyInlineFormat("bold")}
                    className="inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-slate-300 px-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-900"
                    aria-label="굵게"
                    title="굵게 (Ctrl+B)"
                  >
                    B
                  </button>
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyInlineFormat("italic")}
                    className="inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-slate-300 px-2 text-xs italic text-slate-700 transition hover:bg-slate-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-900"
                    aria-label="기울임"
                    title="기울임 (Ctrl+I)"
                  >
                    I
                  </button>
                </div>
              </div>
              <div
                ref={editorRef}
                contentEditable
                role="textbox"
                aria-multiline="true"
                suppressContentEditableWarning
                onCompositionStart={() => {
                  const session = sessionRef.current;
                  if (session?.noteId === selectedNote.id) session.composing = true;
                }}
                onCompositionEnd={finishComposition}
                onInput={event => {
                  if (!(event.nativeEvent as InputEvent).isComposing) syncEditorContent();
                }}
                onBlur={syncEditorContent}
                onKeyDown={handleEditorKeyDown}
                className="min-h-0 flex-1 overflow-y-auto bg-white px-3 py-3 text-left text-sm leading-6 text-slate-800 focus:outline-none dark:bg-black dark:text-neutral-200 [&_strong]:font-semibold [&_em]:italic"
                aria-label="메모 내용"
              />
            </div>
          ) : (
            <div className="m-3 flex flex-1 items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-sm text-slate-500 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-400">
              선택된 메모가 없습니다.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
