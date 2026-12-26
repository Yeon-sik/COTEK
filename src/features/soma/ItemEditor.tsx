import { useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, Check, Copy, Trash2 } from "lucide-react";
import { changeDay, labels, newId, validation } from "./model";
import type { Item } from "./model";
import type { WorkspaceSync } from "./sync";

interface EditorProps {
  item: Item;
  base: number;
  sync: WorkspaceSync;
  blocked: "expired" | "storage" | null;
  onBack(): void;
}

export function ItemEditor({ item, base, sync, blocked, onBack }: EditorProps) {
  const [draft, setDraft] = useState(item);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<"delete" | "discard" | null>(null);
  const label = labels[draft.kind];
  const locked = working || !!blocked;
  const interrupted = blocked === "expired"
    ? "세션이 끝나 저장할 수 없습니다."
    : "기기에 저장할 수 없습니다.";
  function patch(fields: Partial<Item>) {
    setDraft(old => ({ ...old, ...fields }));
    setError("");
    setAsk(null);
  }
  async function save(next: Item, revision = base) {
    if (locked) return;
    const message = validation(next);
    if (message) return setError(message);
    setWorking(true);
    try {
      await sync.save(next, revision);
      onBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : "기기에 저장하지 못했습니다.");
    } finally {
      setWorking(false);
      setAsk(null);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!ask) void save({ ...draft, title: draft.title.trim() });
  }
  return <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-neutral-800">
      <button className="soma-link" type="button" disabled={working}
        onClick={() => JSON.stringify(item) === JSON.stringify(draft) ? onBack() : setAsk("discard")}>
        <ArrowLeft size={17} aria-hidden /> 목록
      </button>
      <h2 className="text-sm font-bold">{label} {base ? "편집" : "추가"}</h2>
      <button className="soma-primary" type="submit" disabled={locked || !!ask}>
        <Check size={17} aria-hidden />{working ? "저장 중" : "저장"}
      </button>
    </div>
    {blocked && <p role="alert" className="soma-error mx-3 mt-3">
      {interrupted} 필요한 내용을 복사한 후 목록으로 돌아가 다시 로그인하세요.
    </p>}
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
      <label>제목
        <input name="title" readOnly={locked} className="soma-field font-semibold" value={draft.title} maxLength={512}
          placeholder={draft.kind === "NOTE" ? "제목은 생략할 수 있어요" : label + " 이름"}
          onChange={e => patch({ title: e.target.value })} />
      </label>
      {draft.kind !== "NOTE" && <div className="grid min-w-0 grid-cols-2 gap-3">
        <label>{draft.kind === "EVENT" ? "시작일" : "마감일"}
          <input name="day" type="date" readOnly={locked} className="soma-field" value={draft.day ?? ""}
            onChange={e => patch(changeDay(draft, e.target.value || null))} />
        </label>
        <label>{draft.kind === "EVENT" ? "시작 시간" : "마감 시간"}
          <input name="start" type="time" readOnly={locked} className="soma-field" value={draft.start ?? ""}
            disabled={!draft.day} onChange={e => patch({ start: e.target.value || null })} />
        </label>
        {draft.kind === "EVENT" && <>
          <label>종료일
            <input name="finish" type="date" readOnly={locked} className="soma-field" value={draft.finish ?? ""}
              disabled={!draft.day} onChange={e => patch({ finish: e.target.value || null, until: e.target.value ? draft.until : null })} />
          </label>
          <label>종료 시간
            <input name="until" type="time" readOnly={locked} className="soma-field" value={draft.until ?? ""} disabled={!draft.day}
              onChange={e => patch({ until: e.target.value || null, finish: draft.finish ?? draft.day })} />
          </label>
        </>}
        <small className="col-span-2 text-slate-600 dark:text-neutral-400">시간은 한국 시간 기준입니다. 시간을 생략할 수 있습니다.</small>
      </div>}
      <label className="flex flex-1 flex-col">{draft.kind === "NOTE" ? "내용" : "설명"}
        <textarea name="content" readOnly={locked} className="soma-field min-h-32 flex-1 resize-y leading-relaxed"
          value={draft.content} rows={draft.kind === "NOTE" ? 10 : 4}
          onChange={e => patch({ content: e.target.value })} />
      </label>
      {draft.kind === "TASK" && <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" disabled={locked} className="h-5 w-5 accent-teal-700" checked={draft.done}
          onChange={e => patch({ done: e.target.checked })} /> 완료
      </label>}
      {base > 0 && <button className="soma-link text-red-700 dark:text-red-300" type="button"
        disabled={locked} onClick={() => setAsk("delete")}><Trash2 size={16} aria-hidden />{label} 삭제</button>}
    </div>
    {ask && <div role="alert" className="soma-notice mx-3 mb-3">
      <p>{ask === "delete" ? "이 계정의 모든 기기에서 삭제할까요?" : "저장하지 않은 변경을 버리고 목록으로 돌아갈까요?"}</p>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" className="soma-link" disabled={working} onClick={() => setAsk(null)}>취소</button>
        <button type="button" className="soma-primary" disabled={working || (ask === "delete" && !!blocked)}
          onClick={() => ask === "delete" ? void save({ ...item, deleted: true }) : onBack()}>
          {ask === "delete" ? "삭제 확인" : "변경 버리기"}
        </button>
      </div>
    </div>}
    {error && !blocked && <div role="alert" className="soma-error mx-3 mb-3">{error}
      {base > 0 && <button type="button" className="soma-link" disabled={working}
        onClick={() => void save({ ...draft, id: newId() }, 0)}><Copy size={15} aria-hidden />새 사본으로 저장</button>}
    </div>}
  </form>;
}
