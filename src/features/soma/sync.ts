import { key, newId, validation, values, visibleRows } from "./model";
import type { Item, Pending, Row, Transport, Workspace, Write } from "./model";

export type SyncPhase = "loading" | "ready" | "syncing" | "offline" | "expired" | "storage" | "slow_down";
export interface SyncView {
  data: Workspace;
  phase: SyncPhase;
  lastSuccess: number | null;
}

function upsert(rows: Row[], entries: Row[]) {
  const merged = new Map(rows.map(row => [key(row), row]));
  for (const row of entries) {
    if ((merged.get(key(row))?.revision ?? 0) < row.revision) merged.set(key(row), row);
  }
  return [...merged.values()];
}
function validCache(data: Workspace, account: string) {
  return data?.format === 1 && data.account === account && Array.isArray(data.rows)
    && Array.isArray(data.pending) && Number.isSafeInteger(data.cursor) && data.cursor >= 0
    && data.rows.every(r => typeof r?.id === "string" && Number.isSafeInteger(r.revision))
    && data.pending.every(p => typeof p?.command?.request === "string" && Number.isSafeInteger(p.command.base));
}

// One instance per native login. Files are committed with compare-and-replace.
// Only local state transitions queue behind storage. A slow request never blocks
// the user's next local edit, and an acknowledgement removes just its request.
export class WorkspaceSync {
  private view: SyncView;
  private listeners = new Set<() => void>();
  private revision = 0;
  private stopped = false;
  private chain = Promise.resolve();
  private active: Promise<void> | null = null;
  private rerun = false;
  constructor(private account: string, private io: Transport) {
    this.view = {
      phase: "loading", lastSuccess: null,
      data: { format: 1, account, rows: [], cursor: 0, pending: [] },
    };
  }
  snapshot = () => this.view;
  subscribe = (callback: () => void) => {
    this.listeners.add(callback);
    return () => { this.listeners.delete(callback); };
  };
  private update(change: Partial<SyncView>) {
    if (this.stopped) return;
    this.view = { ...this.view, ...change };
    this.listeners.forEach(notify => notify());
  }
  async start() {
    try {
      const cached = await this.io.load();
      if (this.stopped) return;
      if (cached) {
        if (!validCache(cached.snapshot, this.account)) throw new Error("storage");
        this.revision = cached.revision;
        this.update({ data: cached.snapshot });
      }
      this.update({ phase: "ready" });
      await this.sync();
    } catch (e) {
      this.update({ phase: e === "expired" ? "expired" : "storage" });
    }
  }
  stop() {
    this.stopped = true;
    this.listeners.clear();
  }
  private allowed() {
    return !this.stopped && !["expired", "loading", "storage"].includes(this.view.phase);
  }
  private write(transform: (current: Workspace) => Workspace) {
    const result = this.chain.then(async () => {
      if (!this.allowed()) throw new Error("계정 저장소에 다시 연결해 주세요.");
      const next = transform(this.view.data);
      if (next === this.view.data) return;
      try {
        const revision = await this.io.persist(next, this.revision);
        if (this.stopped) return;
        this.revision = revision;
        this.update({ data: next });
      } catch (e) {
        this.update({ phase: e === "expired" ? "expired" : "storage" });
        throw new Error("기기에 저장할 수 없습니다. 다른 창과 저장 공간을 확인하세요.");
      }
    });
    this.chain = result.catch(() => {});
    return result;
  }
  async save(item: Item, base: number) {
    const reason = validation(item);
    if (reason) throw new Error(reason);
    await this.write(data => {
      const row = visibleRows(data).find(r => key(r) === key(item));
      if ((row?.revision ?? 0) !== base || (item.deleted && !row)) {
        throw new Error("편집 중 다른 기기에서 변경됐습니다. 새 사본을 저장하거나 다시 열어 주세요.");
      }
      if (data.pending.some(p => key(p.command) === key(item) && p.issue)) {
        throw new Error("이 기록의 동기화 충돌을 먼저 확인하세요.");
      }
      const command = { ...values(item), base, request: newId() };
      return { ...data, pending: [...data.pending, { command }] };
    });
    void this.sync();
  }
  async resolve(id: string, keepCopy: boolean) {
    await this.write(data => {
      const edits = data.pending.filter(p => key(p.command) === id);
      if (!edits.some(edit => edit.issue)) return data;
      const last = edits[edits.length - 1].command;
      const pending = data.pending.filter(p => key(p.command) !== id);
      if (keepCopy) {
        // A new identity preserves both versions, even after a remote delete.
        pending.push({ command: { ...values(last), deleted: false, base: 0, id: newId(), request: newId() } });
      }
      return { ...data, pending };
    });
    void this.sync();
  }
  sync = (): Promise<void> => {
    if (!this.allowed()) return Promise.resolve();
    if (this.active) {
      this.rerun = true;
      return this.active;
    }
    this.active = this.cycle().finally(() => {
      this.active = null;
      if (this.rerun && this.view.phase === "ready") void this.sync();
    });
    return this.active;
  };
  private async cycle() {
    this.rerun = false;
    this.update({ phase: "syncing" });
    try {
      const blocked = new Set<string>();
      const batch = this.view.data.pending;
      for (const entry of batch) {
        if (!this.allowed()) return;
        const op = entry.command;
        if (entry.issue) blocked.add(key(op));
        if (blocked.has(key(op))) continue;
        if (!this.view.data.pending.some(p => p.command.request === op.request)) continue;
        const issue = await this.send(op);
        if (issue) blocked.add(key(op));
      }
      while (this.allowed()) {
        const previous = this.view.data.cursor;
        const page = await this.io.pull(previous);
        if (!this.allowed()) return;
        if (!Number.isSafeInteger(page.cursor) || page.cursor < previous
          || (page.more && page.cursor === previous)) throw new Error("invalid cursor");
        if (page.changes.length) {
          await this.write(data => ({ ...data, cursor: page.cursor, rows: upsert(data.rows, page.changes) }));
        } else if (page.more) throw new Error("empty page");
        if (!page.more) break;
      }
      if (this.allowed()) this.update({ phase: "ready", lastSuccess: Date.now() });
    } catch (e) {
      if (this.allowed()) {
        this.update({ phase: e === "expired" ? "expired" : e === "slow_down" ? "slow_down" : "offline" });
      }
    }
  }
  private async send(op: Write) {
    let ack: { revision: number; change: number };
    try {
      ack = await this.io.push(valuesForSend(op));
    } catch (e) {
      if (e !== "conflict" && e !== "invalid") throw e;
      const issue: Pending["issue"] = e;
      await this.write(data => ({ ...data, pending: data.pending.map(p =>
        p.command.request === op.request ? { ...p, issue } : p) }));
      return true;
    }
    if (ack.revision !== op.base + 1 || !Number.isSafeInteger(ack.change)) throw new Error("invalid receipt");
    await this.write(data => ({
      ...data,
      // Do not advance the pull cursor here. Another installation can commit
      // changes between our last page and this acknowledgement.
      rows: upsert(data.rows, [{ ...values(op), ...ack }]),
      pending: data.pending.filter(p => p.command.request !== op.request),
    }));
    return false;
  }
}
function valuesForSend(op: Write): Write {
  return { ...values(op), request: op.request, base: op.base };
}
