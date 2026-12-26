import { useMemo, useState, useSyncExternalStore } from "react";
import { CalendarDays, CheckSquare2, FileText, Plus, RefreshCw, Settings2, X } from "lucide-react";
import type { Item, Kind, Profile, Row, Workspace } from "./model";
import { blank, key, labels, values, visibleRows } from "./model";
import type { SyncPhase, WorkspaceSync } from "./sync";
import { ItemEditor } from "./ItemEditor";
import { AccountEmail } from "./AccountEmail";

const kinds = ["NOTE", "EVENT", "TASK"] as const;
const icons = { NOTE: FileText, EVENT: CalendarDays, TASK: CheckSquare2 };
const phases: Record<SyncPhase, string> = {
  loading: "기기 기록 확인 중", ready: "동기화 완료", syncing: "동기화 중",
  offline: "연결 대기 중", expired: "다시 로그인해 주세요",
  storage: "기기 저장소 확인 필요", slow_down: "잠시 후 다시 시도합니다",
};

export function timing(row: Item) {
  if (!row.day) return "";
  const start = [row.day, row.start].filter(Boolean).join(" ");
  if (!row.finish) return start;
  const end = [row.finish === row.day && row.until ? null : row.finish, row.until].filter(Boolean).join(" ");
  return start + (end === row.day ? "" : " – " + end);
}

function sortItems(a: Row, b: Row) {
  if (a.kind === "NOTE") return b.change - a.change;
  return Number(a.done) - Number(b.done)
    || (a.day ?? "9999").localeCompare(b.day ?? "9999")
    || (a.start ?? "").localeCompare(b.start ?? "") || b.change - a.change;
}

function Issue({ id, data, decide, disabled }: {
  id: string; data: Workspace; decide: (copy: boolean) => void; disabled: boolean;
}) {
  const pending = data.pending.filter(p => key(p.command) === id);
  const mine = pending[pending.length - 1].command;
  const theirs = data.rows.find(row => key(row) === id);
  const invalid = pending.some(edit => edit.issue === "invalid");
  return <section className="soma-notice space-y-2" aria-label="동기화 충돌">
    <h3 className="font-bold">{labels[mine.kind]} · {invalid ? "서버가 저장을 거부했습니다" : "다른 기기에서 먼저 변경했습니다"}</h3>
    <details><summary className="cursor-pointer">내 편집 · {mine.deleted ? "삭제 요청" : mine.title || "제목 없음"}</summary>
      <p>{timing(mine)}{mine.done ? " · 완료" : ""}</p><p className="whitespace-pre-wrap">{mine.content}</p>
    </details>
    <details><summary className="cursor-pointer">서버 기록 · {!theirs || theirs.deleted ? "없음" : theirs.title || "제목 없음"}</summary>
      {theirs && !theirs.deleted && <><p>{timing(theirs)}{theirs.done ? " · 완료" : ""}</p><p className="whitespace-pre-wrap">{theirs.content}</p></>}
    </details>
    <div className="flex flex-wrap gap-1">
      <button className="soma-secondary" disabled={disabled} onClick={() => decide(false)}>내 편집 버리기</button>
      {!invalid && <button className="soma-primary" disabled={disabled} onClick={() => decide(true)}>내 사본도 보관</button>}
    </div>
  </section>;
}
interface Props {
  profile: Profile;
  sync: WorkspaceSync;
  onLogout(all: boolean): Promise<void>;
  onVerified(profile: Profile): void;
}

export function WorkspacePanel({ profile, sync, onLogout, onVerified }: Props) {
  const { data, phase, lastSuccess } = useSyncExternalStore(sync.subscribe, sync.snapshot);
  const [kind, setKind] = useState<Kind>("NOTE");
  const [editing, setEditing] = useState<{ item: Item; base: number } | null>(null);
  const [settings, setSettings] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const all = useMemo(() => visibleRows(data), [data]);
  const issues = [...new Set(data.pending.filter(p => p.issue).map(p => key(p.command)))];
  const waiting = new Set(data.pending.map(p => key(p.command)));
  const blocked = phase === "expired" || phase === "storage";
  const readOnly = blocked || saving || phase === "loading";
  const rows = all.filter(row => row.kind === kind
    && (!filter || (row.day && row.day <= filter && (row.finish ?? row.day) >= filter))
    && (row.title + "\n" + row.content).toLowerCase().includes(query.trim().toLowerCase())).sort(sortItems);
  async function run(work: () => Promise<void>) {
    if (saving) return;
    setError("");
    setSaving(true);
    try { await work(); }
    catch (e) { setError(e instanceof Error ? e.message : "변경을 저장할 수 없습니다."); }
    finally { setSaving(false); }
  }
  // Keep the editor mounted on a failed write or background session revocation.
  // Its uncommitted draft only exists in React until the local write succeeds.
  if (editing) return <ItemEditor item={editing.item} base={editing.base} sync={sync}
    blocked={blocked ? phase : null} onBack={() => setEditing(null)} />;
  return <>
    <div className="flex shrink-0 items-center justify-between gap-1 border-b border-slate-200 px-3 py-1.5 dark:border-neutral-800">
      <div className="min-w-0 text-xs" role="status">
        <strong>{phase === "ready" && data.pending.length ? "저장 대기" : phases[phase]}</strong>
        <span className="ml-1 text-slate-600 dark:text-neutral-400">
          {data.pending.length ? "· " + data.pending.length + "건" :
            lastSuccess && phase === "ready" ? new Date(lastSuccess).toLocaleTimeString("ko-KR") : ""}
        </span>
      </div>
      <div className="flex shrink-0 gap-1">
        <button className="soma-link" disabled={blocked || phase === "syncing" || phase === "loading"} onClick={() => void sync.sync()}>
          <RefreshCw size={15} className={phase === "syncing" ? "animate-spin" : ""} aria-hidden />동기화
        </button>
        <button className="soma-link" aria-label="계정 관리" aria-expanded={settings}
          disabled={saving} onClick={() => setSettings(!settings)}>
          {settings ? <X size={18} /> : <Settings2 size={18} />}
        </button>
      </div>
    </div>
    {(settings || blocked) ? <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      <h2 className="break-all font-bold">SOMA · {profile.login}</h2>
      {!blocked && <AccountEmail profile={profile} busy={saving} setBusy={setSaving} onVerified={onVerified} />}
      {phase === "storage" && <p className="soma-error" role="alert">기기 파일을 읽거나 저장할 수 없습니다. 다른 창과 저장 공간을 확인하고 다시 로그인하세요. 파일은 자동으로 덮어쓰지 않습니다.</p>}
      {phase === "expired" && <p className="soma-error" role="alert">세션이 종료됐습니다. 이 계정으로 다시 로그인하면 저장 대기 중인 편집을 이어서 동기화합니다.</p>}
      <p className="soma-notice">SOMA 공간에서 저장한 기록만 같은 계정의 기기와 공유됩니다. 앱을 완전히 종료하거나 세션이 만료되면 다시 로그인해야 합니다.</p>
      {data.pending.length > 0 && <p className="soma-notice">동기화가 끝나지 않은 {data.pending.length}건은 이 기기에 남습니다. 같은 계정으로 로그인하면 다시 시도합니다.</p>}
      <p className="text-xs text-slate-600 dark:text-neutral-400">세션 만료 예정 · {new Date(profile.expires).toLocaleString("ko-KR")}</p>
      <button className="soma-secondary w-full" disabled={saving} onClick={() => void onLogout(false)}>이 기기에서 로그아웃</button>
      {!blocked && <button className="soma-link w-full" disabled={saving} onClick={() => void onLogout(true)}>모든 기기에서 로그아웃</button>}
    </div> : <>
      <nav className="grid shrink-0 grid-cols-3 gap-1 px-3 pt-3" aria-label="SOMA 기록 종류">
        {kinds.map(tab => {
          const Icon = icons[tab];
          return <button type="button" key={tab} aria-pressed={kind === tab}
            className={kind === tab ? "soma-primary" : "soma-secondary"}
            onClick={() => { setKind(tab); setFilter(""); setQuery(""); setError(""); }}>
            <Icon size={16} aria-hidden />{labels[tab]}
          </button>;
        })}
      </nav>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {phase === "offline" && <p className="soma-notice">기기에 먼저 저장합니다. 연결되면 자동으로 다시 시도합니다.</p>}
        {error && <p className="soma-error" role="alert">{error}</p>}
        {issues.map(id => <Issue key={id} id={id} data={data} disabled={readOnly || phase !== "ready"}
          decide={copy => void run(() => sync.resolve(id, copy))} />)}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">{labels[kind]} <span className="text-sm text-teal-700 dark:text-teal-300">{rows.length}</span></h2>
          <button className="soma-primary" disabled={readOnly} onClick={() => {
            const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
            setEditing({ item: blank(kind, filter || (kind === "EVENT" ? today : null)), base: 0 });
          }}><Plus size={17} aria-hidden />{labels[kind]} 추가</button>
        </div>
        <div className="flex flex-wrap gap-2">
          <input className="soma-field flex-1 basis-32" type="search" aria-label="기록 검색" placeholder="제목 · 내용 검색"
            value={query} onChange={e => setQuery(e.target.value)} />
          {kind !== "NOTE" && <input type="date" className="soma-field flex-1 basis-36" aria-label="날짜별 보기"
            value={filter} onChange={e => setFilter(e.target.value)} />}
        </div>
        {!rows.length && phase !== "loading" && <div className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center text-sm dark:border-neutral-700">
          {query || filter ? <button className="soma-link" onClick={() => { setFilter(""); setQuery(""); }}>조건에 맞는 기록이 없습니다. 전체 보기</button>
            : <><p className="font-semibold">아직 저장한 {labels[kind]} 기록이 없습니다.</p>
              <p className="mt-2 text-xs text-slate-600 dark:text-neutral-400">여기에 추가하면 같은 계정의 다른 기기에서도 볼 수 있습니다.</p></>}
        </div>}
        <ul className="space-y-2">
          {rows.map(row => <li key={key(row)} className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 dark:border-neutral-800 dark:bg-neutral-900">
            {row.kind === "TASK" && <label className="flex h-11 w-10 shrink-0 items-center justify-center">
              <input type="checkbox" checked={row.done} className="h-5 w-5 accent-teal-700"
                aria-label={row.title + " 완료"} disabled={readOnly || issues.includes(key(row))}
                onChange={() => void run(() => sync.save({ ...row, done: !row.done }, row.revision))} />
            </label>}
            <button type="button" className="flex min-w-0 flex-1 flex-col items-start gap-1 px-2 py-3 text-left"
              disabled={readOnly || issues.includes(key(row))}
              onClick={() => setEditing({ item: values(row), base: row.revision })}>
              {row.day && <time className="text-xs font-medium text-teal-800 dark:text-teal-300">{timing(row)}</time>}
              <span className={"w-full truncate font-semibold " + (row.done ? "line-through opacity-60" : "")}>{row.title || "제목 없음"}</span>
              {row.content && <span className="w-full truncate text-sm text-slate-600 dark:text-neutral-400">{row.content}</span>}
              {waiting.has(key(row)) && <span className="text-xs text-amber-700 dark:text-amber-300">{issues.includes(key(row)) ? "확인 필요" : "기기에 저장됨"}</span>}
            </button>
          </li>)}
        </ul>
      </div>
    </>}
  </>;
}
