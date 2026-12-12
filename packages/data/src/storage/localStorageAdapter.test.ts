import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LocalDataSnapshot } from "../snapshot";
import { LocalStorageAdapter, STORAGE_KEY as CURRENT_KEY } from "./localStorageAdapter";
import { createEmptySnapshot } from "./storageAdapter";
import { makeNote, makeSnapshot, makeTask, makeWorkoutRecord } from "../../testing/fixtures";
import { initializeSyncState } from "../sync/syncState";

const STORAGE_KEY = "localsyncmemo:snapshot:v1";

class BrowserStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

let browserStorage: BrowserStorage;

beforeEach(() => {
  browserStorage = new BrowserStorage();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: browserStorage },
  });
});

describe("LocalStorageAdapter", () => {
  it.each([1, 2])("does not migrate or save over a v%s snapshot with a damaged pending note", async version => {
    const first = makeNote({ id: "n1" });
    const second = makeNote({ id: "n2" });
    const snapshot = initializeSyncState(makeSnapshot({ notes: [first, second] }), null, second.deviceId);
    const raw = JSON.stringify({ version, snapshot: { ...snapshot, notes: [first, { ...second, content: 42 }] } });
    const key = version === 1 ? STORAGE_KEY : CURRENT_KEY;
    browserStorage.setItem(key, raw);
    const adapter = new LocalStorageAdapter();
    await expect(adapter.load()).rejects.toThrow("기존 데이터는 지우지 말고");
    await expect(adapter.save(createEmptySnapshot())).rejects.toThrow();
    expect(browserStorage.getItem(key)).toBe(raw);
    if (version === 1) expect(browserStorage.getItem(CURRENT_KEY)).toBeNull();

    browserStorage.setItem(key, JSON.stringify({ version, snapshot }));
    const restored = await adapter.load();
    expect(restored.syncState?.pending).toEqual(snapshot.syncState?.pending);
    await adapter.save(restored);
    expect((await new LocalStorageAdapter().load()).notes.map(row => row.id)).toEqual(["n1", "n2"]);
  });

  it.each([
    null, [], "invalid", {}, { notes: {} }, { tasks: null }, { projects: [null] },
    { devices: [{}] }, { fitnessNutritionSummaries: [false] }, { fitnessNutritionSummaries: {} },
  ])("rejects malformed stored data without rewriting the envelope (%j)", async snapshot => {
    const raw = JSON.stringify({ version: 2, snapshot });
    browserStorage.setItem(CURRENT_KEY, raw);
    await expect(new LocalStorageAdapter().load()).rejects.toThrow("기존 데이터는 지우지 말고");
    expect(browserStorage.getItem(CURRENT_KEY)).toBe(raw);
  });

  it("preserves an orphaned pending revision for recovery instead of silently resaving it", async () => {
    const note = makeNote();
    const snapshot = initializeSyncState(makeSnapshot({ notes: [note] }), null, note.deviceId);
    const raw = JSON.stringify({ version: 2, snapshot: { ...snapshot, notes: [] } });
    browserStorage.setItem(CURRENT_KEY, raw);
    await expect(new LocalStorageAdapter().load()).rejects.toThrow("기존 데이터는 지우지 말고");
    expect(browserStorage.getItem(CURRENT_KEY)).toBe(raw);
  });

  it.each([1, 2])("preserves new Task details, recurrence and completion provenance after v%s reload", async version => {
    const task = makeTask({ isDone: true, completedAt: "2026-11-07T01:00:00Z", skippedAt: null,
      description: "keep the full explanation", category: "study", checklist: [{ id: "item", text: "read notes", isDone: true }],
      recurrence: { frequency: "MONTHLY", interval: 1, anchorDate: "2026-10-31" },
      recurrenceSeriesId: "series", recurrenceOccurrence: 1, projectActionId: "project-action" });
    const raw = JSON.stringify({ version, snapshot: makeSnapshot({ tasks: [task] }) });
    browserStorage.setItem(`localsyncmemo:snapshot:v${version}`, raw);
    const adapter = new LocalStorageAdapter();
    const loaded = await adapter.load();
    expect(loaded.tasks[0]).toMatchObject(task);
    await adapter.save(loaded);
    expect((await new LocalStorageAdapter().load()).tasks).toEqual(loaded.tasks);
    if (version === 1) expect(browserStorage.getItem(STORAGE_KEY)).toBe(raw);
  });

  it("keeps a legacy completion timestamp unknown", async () => {
    browserStorage.setItem(STORAGE_KEY, JSON.stringify(makeSnapshot({ tasks: [makeTask({ isDone: true })] })));
    const task = (await new LocalStorageAdapter().load()).tasks[0];
    expect(task.isDone).toBe(true);
    expect(task.completedAt ?? null).toBeNull();
  });

  it("does not discard a task or replace source JSON when workflow data is corrupt", async () => {
    const raw = JSON.stringify({ version: 2, snapshot: makeSnapshot({ tasks: [{ ...makeTask(), checklist: { unexpected: true } }] as never }) });
    browserStorage.setItem("localsyncmemo:snapshot:v2", raw);
    await expect(new LocalStorageAdapter().load()).rejects.toThrow("기존 데이터는 지우지 말고");
    expect(browserStorage.getItem("localsyncmemo:snapshot:v2")).toBe(raw);
  });

  it.each([1, 2])("upgrades v%s without losing pending conflict, local-only Action or tombstone", async version => {
    const scope = { backend: "https://example.supabase.co", userId: "owner" };
    const initial = makeTask({ id: "local-action", sourceNamespace: "release-test", externalKey: "same-identity",
      actionOwnerScope: scope.userId, origin: "CHATGPT", registrationState: "CONFIRMED" });
    const edited = { ...initial, text: "unsynced user edit", updatedAt: "2026-10-20T00:00:00Z" };
    const deleted = makeTask({ id: "deleted-task", deletedAt: "2026-10-19T00:00:00Z" });
    const snapshot = initializeSyncState(makeSnapshot({ tasks: [edited, deleted] }), scope, edited.deviceId);
    snapshot.syncState!.pending = [
      { collection: "tasks", id: edited.id, revision: 1, operation: "ENSURE_ACTION", initialTask: initial,
        conflictTask: { ...initial, text: "server copy" } },
      { collection: "tasks", id: deleted.id, revision: 2 },
    ];
    snapshot.syncState!.nextRevision = 2;
    const key = `localsyncmemo:snapshot:v${version}`;
    const oldRaw = JSON.stringify({ version, snapshot });
    browserStorage.setItem(key, oldRaw);
    const adapter = new LocalStorageAdapter();
    const loaded = await adapter.load();
    expect(loaded.tasks).toMatchObject(snapshot.tasks);
    expect(loaded.syncState).toEqual(snapshot.syncState);
    await adapter.save(loaded);
    const restarted = await new LocalStorageAdapter().load();
    expect(restarted.tasks).toEqual(loaded.tasks);
    expect(restarted.syncState).toEqual(snapshot.syncState);
    if (version === 1) expect(browserStorage.getItem(key)).toBe(oldRaw);
    expect(() => initializeSyncState(restarted, { ...scope, userId: "other-owner" }, edited.deviceId)).toThrow("다른 서버/계정");
    expect((await new LocalStorageAdapter().load()).syncState?.pending).toHaveLength(2);
  });

  it("retains the old snapshot when an upgrade write fails", async () => {
    const raw = JSON.stringify(makeSnapshot({ tasks: [makeTask({ text: "only local copy" })] }));
    browserStorage.setItem(STORAGE_KEY, raw);
    const write = vi.spyOn(browserStorage, "setItem").mockImplementation(() => { throw new Error("quota"); });
    await expect(new LocalStorageAdapter().load()).rejects.toThrow("기존 데이터는 지우지 말고");
    expect(browserStorage.getItem(STORAGE_KEY)).toBe(raw);
    expect(browserStorage.getItem("localsyncmemo:snapshot:v2")).toBeNull();
    write.mockRestore();
    expect((await new LocalStorageAdapter().load()).tasks[0].text).toBe("only local copy");
  });

  it("copies v1 to v2 while retaining the recovery source", async () => {
    const legacy = JSON.stringify(createEmptySnapshot());
    browserStorage.setItem(STORAGE_KEY, legacy);
    await new LocalStorageAdapter().load();
    expect(browserStorage.getItem(STORAGE_KEY)).toBe(legacy);
    expect(JSON.parse(browserStorage.getItem("localsyncmemo:snapshot:v2")!).version).toBe(2);
  });

  it("refuses a stale writer instead of replacing another window's data", async () => {
    const first = new LocalStorageAdapter(), second = new LocalStorageAdapter();
    await first.load(); await second.load();
    const changed = { ...createEmptySnapshot(), devices: [{ id: "new", name: "saved", lastSeenAt: "2026-10-18", appVersion: null }] };
    await first.save(changed);
    await expect(second.save(createEmptySnapshot())).rejects.toThrow("다른 창");
    expect((await new LocalStorageAdapter().load()).devices[0].id).toBe("new");
  });

  it("never falls back to old v1 after a damaged v2 exists", async () => {
    browserStorage.setItem(STORAGE_KEY, JSON.stringify(createEmptySnapshot()));
    browserStorage.setItem("localsyncmemo:snapshot:v2", "broken");
    await expect(new LocalStorageAdapter().load()).rejects.toThrow("기존 데이터는 지우지 말고");
    expect(browserStorage.getItem("localsyncmemo:snapshot:v2")).toBe("broken");
  });

  it("normalizes legacy snapshots without losing sync audit fields", async () => {
    const updatedAt = "2026-07-31T10:00:00.000Z";
    browserStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        notes: [
          {
            id: "note-1",
            title: "legacy",
            content: "content",
            updatedAt,
            deletedAt: null,
            deviceId: "device-a",
          },
        ],
        tasks: [
          {
            id: "task-1",
            text: "legacy task",
            isDone: false,
            orderIndex: 0,
            updatedAt,
            deletedAt: null,
            deviceId: "device-a",
          },
        ],
        workoutRecords: [
          {
            id: "workout-1",
            date: "2026-07-31",
            workoutType: "cardio",
            category: "run",
            exerciseName: "running",
            durationMinutes: 30,
            updatedAt,
            deletedAt: null,
            deviceId: "device-a",
          },
        ],
        mealRecords: [
          {
            id: "meal-legacy",
            date: "2026-07-31",
            menu: "archived meal",
            calories: 400,
            proteinGrams: 25,
            carbsGrams: null,
            fatGrams: null,
            sourceApp: "fitness",
            scope: "fitness",
            metadata: {},
            updatedAt,
            deletedAt: null,
            deviceId: "device-a",
          },
        ],
        weightRecords: [
          {
            id: "weight-legacy",
            date: "2026-07-31",
            weightKg: 72.4,
            sourceApp: "fitness",
            scope: "fitness",
            metadata: {},
            updatedAt,
            deletedAt: null,
            deviceId: "device-a",
          },
        ],
        devices: [],
      }),
    );

    const snapshot = await new LocalStorageAdapter().load();

    expect(snapshot.notes[0]).toMatchObject({
      createdAt: updatedAt,
      isBackfilled: false,
      backfilledAt: null,
      backfillReason: null,
    });
    expect(snapshot.tasks[0]).toMatchObject({
      dueDate: null,
      dueTime: null,
      plannedDate: null,
    });
    expect(snapshot.workoutRecords[0]).toMatchObject({
      durationSeconds: 1_800,
      averageHeartRate: null,
      sourceApp: "os",
      scope: "both",
      metadata: {},
    });
    expect(snapshot.mealRecords[0]).toMatchObject({ id: "meal-legacy", menu: "archived meal", sourceApp: "fitness" });
    expect(snapshot.weightRecords[0]).toMatchObject({ id: "weight-legacy", weightKg: 72.4, sourceApp: "fitness" });
    expect(snapshot.fitnessWeightRecords).toEqual([]);
  });

  it("persists the remote Fitness read model separately from the local workout archive", async () => {
    const archive = makeWorkoutRecord({ id: "archive", sourceApp: "os" });
    const shared = makeWorkoutRecord({
      id: "remote-legs",
      sourceApp: "fitness",
      scope: "both",
      category: "하체",
      metadata: { status: "completed" },
    });
    const adapter = new LocalStorageAdapter();
    await adapter.save({
      ...createEmptySnapshot(),
      workoutRecords: [archive],
      fitnessSharedWorkoutRecords: [shared],
    });

    const loaded = await adapter.load();
    expect(loaded.workoutRecords).toMatchObject([{ id: "archive" }]);
    expect(loaded.fitnessSharedWorkoutRecords).toMatchObject([{
      id: "remote-legs",
      category: "하체",
      sourceApp: "fitness",
      scope: "both",
      metadata: { status: "completed" },
    }]);
  });

  it("keeps URL-only Project rows readable and adds nullable GitHub identity fields", async () => {
    const updatedAt = "2026-07-31T10:00:00.000Z";
    browserStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        projects: [
          {
            id: "project-legacy",
            name: "Legacy project",
            repository: "https://github.com/octo/repo",
            branch: "develop",
            status: "PLANNED",
            currentSummary: "current",
            targetSummary: "target",
            lastVerifiedCommit: "old-sha",
            lastVerifiedAt: "2026-07-30T00:00:00.000Z",
            updatedAt,
            deletedAt: null,
            deviceId: "device-a",
          },
        ],
      }),
    );

    const snapshot = await new LocalStorageAdapter().load();

    expect(snapshot.projects[0]).toMatchObject({
      repository: "https://github.com/octo/repo",
      branch: "develop",
      githubRepositoryId: null,
      githubOwner: null,
      githubRepo: null,
      lastVerifiedCommit: "old-sha",
    });
  });

  it("drops partial GitHub identity values while loading a snapshot", async () => {
    const updatedAt = "2026-07-31T10:00:00.000Z";
    browserStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        projects: [
          {
            id: "project-partial",
            name: "Partial project",
            repository: null,
            branch: null,
            githubRepositoryId: "42",
            githubOwner: "octo",
            githubRepo: null,
            status: "PLANNED",
            currentSummary: "current",
            targetSummary: "target",
            lastVerifiedCommit: null,
            lastVerifiedAt: null,
            updatedAt,
            deletedAt: null,
            deviceId: "device-a",
          },
        ],
      }),
    );

    const snapshot = await new LocalStorageAdapter().load();

    expect(snapshot.projects[0]).toMatchObject({
      githubRepositoryId: null,
      githubOwner: null,
      githubRepo: null,
    });
  });

  it("writes the versioned envelope and restores it", async () => {
    const adapter = new LocalStorageAdapter();
    const snapshot: LocalDataSnapshot = {
      ...createEmptySnapshot(),
      devices: [
        {
          id: "device-a",
          name: "Desktop",
          lastSeenAt: "2026-08-01T00:00:00.000Z",
          appVersion: null,
        },
      ],
    };

    await adapter.save(snapshot);

    const stored = JSON.parse(browserStorage.getItem("localsyncmemo:snapshot:v2") ?? "{}") as {
      version?: number;
      snapshot?: LocalDataSnapshot;
    };
    expect(stored.version).toBe(2);
    expect(stored.snapshot).toEqual(snapshot);
    expect(await adapter.load()).toEqual(snapshot);
  });

  it("reports corrupt JSON instead of silently replacing user data", async () => {
    browserStorage.setItem(STORAGE_KEY, "{not-json");

    await expect(new LocalStorageAdapter().load()).rejects.toThrow(
      "기존 데이터는 지우지 말고",
    );
  });
});
