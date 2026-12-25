import { describe, expect, it, vi } from "vitest";
import type { Checkpoint, Row, Transport, Write } from "./model";
import { blank, changeDay, key, validation, values, visibleRows } from "./model";
import { WorkspaceSync } from "./sync";

const owner = "test-workspace";
const note = () => ({ ...blank("NOTE"), title: "first", content: "memo" });
const empty = () => ({ changes: [], more: false, cursor: 0 });
function memory() {
  let file: Checkpoint | null = null;
  const io: Transport = {
    load: async () => file,
    persist: async (snapshot, expected) => {
      if (expected !== (file?.revision ?? 0)) throw "storage";
      file = { snapshot: structuredClone(snapshot), revision: expected + 1 };
      return file.revision;
    },
    pull: async cursor => ({ ...empty(), cursor }),
    push: async op => ({ revision: op.base + 1, change: op.base + 1 }),
  };
  return io;
}
async function wait(sync: WorkspaceSync, phase: "ready" | "offline" | "expired" = "ready") {
  await vi.waitFor(() => expect(sync.snapshot().phase).toBe(phase), { interval: 5 });
}
function deferred<T>() {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { resolve, promise };
}

describe("account-only COTEK workspace", () => {
  it("never pushes a legacy snapshot or a file from another owner", async () => {
    const io = memory();
    const spy = vi.spyOn(io, "push");
    const first = new WorkspaceSync(owner, io);
    await first.start();
    io.push = vi.fn().mockRejectedValue("unavailable");
    await first.save(note(), 0);
    await wait(first, "offline");
    first.stop();
    const other = new WorkspaceSync("different account", io);
    await other.start();
    expect(other.snapshot().phase).toBe("storage");
    expect(visibleRows(other.snapshot().data)).toHaveLength(0);
    expect(io.push).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
    io.load = vi.fn().mockResolvedValue({ revision: 1, snapshot: { notes: [note()] } });
    const legacy = new WorkspaceSync(owner, io);
    await legacy.start();
    expect(legacy.snapshot().phase).toBe("storage");
    expect(io.push).toHaveBeenCalledTimes(1);
  });

  it("durably stores before sending, replays unchanged request IDs after restart and strips personal fields", async () => {
    const io = memory();
    const delivered: Write[] = [];
    io.push = async op => {
      const saved = await io.load();
      expect(saved?.snapshot.pending[0].command.request).toBe(op.request);
      delivered.push(op);
      if (delivered.length === 1) throw "unavailable";
      return { revision: 1, change: 5 };
    };
    const first = new WorkspaceSync(owner, io);
    await first.start();
    const untrusted = { ...note(), owner_id: "legacy", repository: "private", syncState: {} };
    await first.save(untrusted, 0);
    await wait(first, "offline");
    expect(visibleRows(first.snapshot().data)).toHaveLength(1);
    first.stop();
    const second = new WorkspaceSync(owner, io);
    await second.start();
    expect(delivered[0]).toEqual(delivered[1]);
    expect(delivered[0]).not.toHaveProperty("owner_id");
    expect(delivered[0]).not.toHaveProperty("repository");
    expect(second.snapshot().data.pending).toEqual([]);
    expect(second.snapshot().data.rows[0].change).toBe(5);
  });

  it("does not send failed local saves", async () => {
    const io = memory();
    io.persist = vi.fn().mockRejectedValue("storage");
    const push = vi.spyOn(io, "push");
    const sync = new WorkspaceSync(owner, io);
    await sync.start();
    await expect(sync.save(note(), 0)).rejects.toThrow();
    expect(sync.snapshot().phase).toBe("storage");
    expect(push).not.toHaveBeenCalled();
  });

  it("retains a new edit while the first acknowledgement is outstanding", async () => {
    const io = memory();
    const delayed = deferred<{ revision: number; change: number }>();
    const send = vi.fn(io.push).mockReturnValueOnce(delayed.promise);
    io.push = send;
    const sync = new WorkspaceSync(owner, io);
    await sync.start();
    const item = note();
    await sync.save(item, 0);
    await sync.save({ ...item, content: "second" }, 1);
    expect(sync.snapshot().data.pending).toHaveLength(2);
    delayed.resolve({ revision: 1, change: 1 });
    await wait(sync);
    expect(send.mock.calls.map(([cmd]) => cmd.base)).toEqual([0, 1]);
    expect(visibleRows(sync.snapshot().data)[0]).toMatchObject({ revision: 2, content: "second" });
    expect(sync.snapshot().data.pending).toHaveLength(0);
  });

  it("pulls all pages including a different record before the local receipt and hides tombstones", async () => {
    const io = memory();
    const other: Row = { ...note(), revision: 1, change: 1 };
    const sync = new WorkspaceSync(owner, io);
    await sync.start();
    io.push = async () => ({ revision: 1, change: 3 });
    io.pull = async cursor => cursor === 0 ? { changes: [other], cursor: 1, more: true }
      : { changes: [{ ...other, deleted: true, revision: 2, change: 4 }], cursor: 4, more: false };
    await sync.save(note(), 0);
    await wait(sync);
    expect(sync.snapshot().data.cursor).toBe(4);
    expect(visibleRows(sync.snapshot().data)).toHaveLength(1);
    expect(sync.snapshot().data.rows.some(row => row.id === other.id && row.deleted)).toBe(true);
  });

  it("does not replay an edit on top of a remote version or block unrelated pending work", async () => {
    const io = memory();
    const row: Row = { ...note(), change: 1, revision: 1 };
    io.pull = async () => ({ changes: [row], cursor: 1, more: false });
    const sync = new WorkspaceSync(owner, io);
    await sync.start();
    io.push = vi.fn().mockRejectedValue("unavailable");
    await sync.save({ ...row, title: "mine" }, 1);
    await wait(sync, "offline");
    await sync.save({ ...blank("TASK"), title: "other" }, 0);
    await wait(sync, "offline");
    io.pull = async () => ({ changes: [{ ...row, change: 2, title: "theirs", revision: 2 }], cursor: 2, more: false });
    io.push = async cmd => {
      if (cmd.id === row.id) throw "conflict";
      return { revision: 1, change: 3 };
    };
    await sync.sync();
    expect(sync.snapshot().data.pending).toHaveLength(1);
    expect(sync.snapshot().data.pending[0].issue).toBe("conflict");
    await sync.resolve(key(row), true);
    await wait(sync);
    expect(visibleRows(sync.snapshot().data).map(r => r.title).sort()).toEqual(["mine", "other", "theirs"]);
    expect(sync.snapshot().data.pending).toHaveLength(0);
  });

  it("discards responses after logout, and blocks writes after expiry", async () => {
    const io = memory();
    const late = deferred<Awaited<ReturnType<Transport["pull"]>>>();
    const sync = new WorkspaceSync(owner, io);
    await sync.start();
    io.pull = () => late.promise;
    const request = sync.sync();
    sync.stop();
    late.resolve({ changes: [{ ...note(), revision: 1, change: 1 }], cursor: 1, more: false });
    await request;
    expect(await io.load()).toBeNull();
    io.pull = vi.fn().mockRejectedValue("expired");
    const next = new WorkspaceSync(owner, io);
    await next.start();
    await wait(next, "expired");
    await expect(next.save(note(), 0)).rejects.toThrow();
  });

  it("keeps task deadlines independent from event date ranges, including first assignment", () => {
    const task = { ...blank("TASK"), title: "work" };
    const dated = { ...task, ...changeDay(task, "2027-03-22"), start: "09:30" };
    expect(dated).toMatchObject({ day: "2027-03-22", start: "09:30", finish: null, until: null });
    expect(validation(dated)).toBeNull();
    expect(validation({ ...dated, finish: dated.day })).toBeTruthy();
    expect(changeDay(dated, null)).toMatchObject({ day: null, start: null, finish: null, until: null });
    const event = { ...dated, kind: "EVENT" as const, finish: dated.day, until: "11:00" };
    expect(changeDay(event, "2027-03-23")).toMatchObject({ finish: "2027-03-23", until: "11:00" });
  });

  it("rejects stale open editors and impossible times", async () => {
    const event = { ...blank("EVENT", "2027-03-03"), title: "event", start: "11:00", finish: "2027-03-03", until: "09:45" };
    expect(validation(event)).toBeTruthy();
    const io = memory();
    const sync = new WorkspaceSync(owner, io);
    await sync.start();
    const row = note();
    await sync.save(row, 0);
    await wait(sync);
    await expect(sync.save(values(row), 0)).rejects.toThrow("변경");
  });
});
