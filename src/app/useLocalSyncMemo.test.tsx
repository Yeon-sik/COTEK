import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptySnapshot, type StorageAdapter } from "@personal-os/data/storage";
import {
  initializeSyncState,
  type PendingRevision,
  type AuthState,
  type FinanceDailySummary,
  type RealtimeOptions,
  type RealtimeSubscription,
  type SyncClient,
  type SyncContext,
  type SyncResult,
  type SyncStatus,
} from "@personal-os/data/sync";
import type {
  Device,
  FitnessSummaryProjectionV2,
  LocalDataSnapshot,
  Note,
} from "../types";
import { getOrCreateDevice } from "@personal-os/platform/device";
import { getAutostartEnabled } from "@personal-os/platform/desktop/autostart";
import { makeMealRecord, makeWeightRecord, makeWorkoutRecord } from "@personal-os/data/testing";
import { useLocalSyncMemo } from "./useLocalSyncMemo";

const edition = vi.hoisted(() => ({ hosted: false }));
vi.mock("./edition", async importOriginal => ({
  ...await importOriginal<typeof import("./edition")>(),
  get somaCloudEnabled() { return edition.hosted; },
}));

vi.mock("@personal-os/platform/device", async () => {
  const actual = await vi.importActual<typeof import("@personal-os/platform/device")>(
    "@personal-os/platform/device",
  );

  return {
    ...actual,
    getOrCreateDevice: vi.fn(),
  };
});

vi.mock("@personal-os/platform/desktop/autostart", () => ({
  getAutostartEnabled: vi.fn(),
  setAutostartEnabled: vi.fn(async (enabled: boolean) => ({
    enabled,
    error: null,
    supported: true,
  })),
}));

const device: Device = {
  id: "device-a",
  name: "Test device",
  lastSeenAt: "2026-08-01T00:00:00.000Z",
  appVersion: "1.0.0",
};

const syncedStatus: SyncStatus = {
  mode: "synced",
  label: "synced",
  detail: "동기화됨",
  isOnline: true,
  lastSyncedAt: "2026-08-01T00:00:00.000Z",
  isConfigured: true,
};

function createNote(id: string, updatedAt: string): Note {
  return {
    id,
    title: id,
    content: "",
    createdAt: updatedAt,
    updatedAt,
    deletedAt: null,
    deviceId: device.id,
    isBackfilled: false,
    backfilledAt: null,
    backfillReason: null,
  };
}

class MemoryStorage implements StorageAdapter {
  readonly saved: LocalDataSnapshot[] = [];

  constructor(
    private readonly snapshot: LocalDataSnapshot,
    private readonly trace: string[] = [],
  ) {}

  async load(): Promise<LocalDataSnapshot> {
    this.trace.push("load");
    return structuredClone(this.snapshot);
  }

  async save(snapshot: LocalDataSnapshot): Promise<void> {
    this.trace.push("save");
    this.saved.push(structuredClone(snapshot));
  }
}

class RestartStorage extends MemoryStorage {
  async load(): Promise<LocalDataSnapshot> {
    const latest = this.saved.at(-1);
    return latest ? structuredClone(latest) : super.load();
  }
}

function checkpoint(snapshot = createEmptySnapshot()): LocalDataSnapshot {
  const initialized = initializeSyncState(snapshot, { backend: "https://example.supabase.co", userId: "user-a" }, device.id);
  return { ...initialized, syncState: { ...initialized.syncState!, pending: [], cursor: { epoch: "epoch", revision: "0" } } };
}

class FakeSyncClient implements SyncClient {
  readonly trace: string[];
  readonly pushSnapshots: LocalDataSnapshot[] = [];
  readonly activeDeviceCalls: SyncContext[] = [];
  status: SyncStatus = syncedStatus;
  authState: AuthState = { userId: null, email: null };
  pullSnapshot: LocalDataSnapshot | null = null;
  pushResultSnapshot: LocalDataSnapshot | undefined = undefined;
  pushGate: Promise<void> | null = null;
  acknowledgeSent = false;
  pushAcknowledged: PendingRevision[] | undefined;
  pushReceived: SyncResult["received"];
  activeRemoteOperations = 0;
  maxConcurrentRemoteOperations = 0;
  realtimeOptions: RealtimeOptions | null = null;
  realtimeUnsubscribeCount = 0;
  heartbeatUnsubscribeCount = 0;

  constructor(trace: string[] = []) {
    this.trace = trace;
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  isConfigured(): boolean {
    return true;
  }

  getBackend(): string { return "https://example.supabase.co"; }

  async getAuthState(): Promise<AuthState> {
    this.trace.push("auth");
    return this.authState;
  }

  async signIn(email: string): Promise<AuthState> {
    this.trace.push("signIn");
    this.authState = { userId: "user-a", email };
    return this.authState;
  }

  async signOut(): Promise<void> {
    this.trace.push("signOut");
    this.authState = { userId: null, email: null };
  }

  async getFinanceDailySummaries(
    _userId: string,
    _fromDate: string,
    _toDate: string,
  ): Promise<FinanceDailySummary[]> {
    return [];
  }

  async pull(
    localSnapshot: LocalDataSnapshot,
    _context: SyncContext,
  ): Promise<LocalDataSnapshot> {
    this.trace.push("pull");
    this.activeRemoteOperations += 1;
    this.maxConcurrentRemoteOperations = Math.max(
      this.maxConcurrentRemoteOperations,
      this.activeRemoteOperations,
    );
    try {
      return structuredClone(this.pullSnapshot ?? localSnapshot);
    } finally {
      this.activeRemoteOperations -= 1;
    }
  }

  async push(
    localSnapshot: LocalDataSnapshot,
    _context: SyncContext,
  ): Promise<SyncResult> {
    this.trace.push("push");
    this.activeRemoteOperations += 1;
    this.maxConcurrentRemoteOperations = Math.max(
      this.maxConcurrentRemoteOperations,
      this.activeRemoteOperations,
    );
    const pushGate = this.pushGate;
    this.pushGate = null;
    try {
      if (pushGate) {
        await pushGate;
      }
      this.pushSnapshots.push(structuredClone(localSnapshot));
      return {
        changedRows: 0,
        status: this.status,
        snapshot: this.pushResultSnapshot,
        acknowledged: this.acknowledgeSent ? structuredClone(localSnapshot.syncState?.pending ?? []) : this.pushAcknowledged,
        received: this.pushReceived,
      };
    } finally {
      this.activeRemoteOperations -= 1;
    }
  }

  subscribeRealtime(options: RealtimeOptions): RealtimeSubscription {
    this.trace.push("realtime");
    this.realtimeOptions = options;

    return {
      unsubscribe: () => {
        this.realtimeUnsubscribeCount += 1;
      },
    };
  }

  startHeartbeat(_context: SyncContext): RealtimeSubscription {
    this.trace.push("heartbeat");

    return {
      unsubscribe: () => {
        this.heartbeatUnsubscribeCount += 1;
      },
    };
  }

  async getActiveDevices(
    context: SyncContext,
    fallbackDevices: Device[],
  ): Promise<Device[]> {
    this.trace.push("activeDevices");
    this.activeDeviceCalls.push(context);
    return fallbackDevices;
  }
}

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

type HookValue = ReturnType<typeof useLocalSyncMemo>;

let currentHook: HookValue;
let renderer: ReactTestRenderer | null = null;
let browserStorage: BrowserStorage;

function Harness({
  storage,
  syncClient,
  userId = "user-a",
}: {
  storage: StorageAdapter;
  syncClient?: SyncClient;
  userId?: string | null;
}) {
  currentHook = useLocalSyncMemo(storage, syncClient, userId ?? undefined);
  return null;
}

async function flushEffects(iterations = 8): Promise<void> {
  for (let index = 0; index < iterations; index += 1) {
    await Promise.resolve();
  }
}

async function renderHook(
  storage: StorageAdapter,
  syncClient?: SyncClient,
  userId: string | null = "user-a",
): Promise<HookValue> {
  await act(async () => {
    renderer = create(
      <Harness storage={storage} syncClient={syncClient} userId={userId} />,
    );
    await flushEffects();
  });

  return currentHook;
}

async function settleInitialSave(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
    await flushEffects();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-08-01T00:00:00.000Z"));
  browserStorage = new BrowserStorage();

  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      addEventListener: vi.fn(),
      clearInterval: (id: number) => globalThis.clearInterval(id),
      clearTimeout: (id: number) => globalThis.clearTimeout(id),
      localStorage: browserStorage,
      removeEventListener: vi.fn(),
      setInterval: (handler: TimerHandler, timeout?: number) =>
        globalThis.setInterval(handler, timeout) as unknown as number,
      setTimeout: (handler: TimerHandler, timeout?: number) =>
        globalThis.setTimeout(handler, timeout) as unknown as number,
    },
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { onLine: true, platform: "Win32" },
  });

  vi.mocked(getOrCreateDevice).mockResolvedValue(device);
  vi.mocked(getAutostartEnabled).mockResolvedValue({
    enabled: false,
    error: null,
    supported: true,
  });
});

afterEach(async () => {
  if (renderer) {
    await act(async () => {
      renderer?.unmount();
      await flushEffects();
    });
  }
  renderer = null;
  edition.hosted = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useLocalSyncMemo", () => {
  it("keeps a hosted guest local across edits and restart with a prior Personal queue and credentials", async () => {
    edition.hosted = true;
    const savedConfig = JSON.stringify({
      version: 2,
      config: { supabaseUrl: "https://example.supabase.co", supabaseAnonKey: "test", boundUserId: "user-a" },
    });
    const configKey = "localsyncmemo:supabase-config:v2";
    browserStorage.setItem(configKey, savedConfig);
    const configReads = vi.spyOn(browserStorage, "getItem");
    const queued = initializeSyncState({
      ...createEmptySnapshot(), notes: [createNote("earlier", device.lastSeenAt)],
    }, { backend: "https://example.supabase.co", userId: "user-a" }, device.id);
    queued.syncState!.cursor = { epoch: "epoch", revision: "34" };
    expect(queued.syncState?.pending).toHaveLength(1);
    const storage = new RestartStorage(queued);
    await renderHook(storage, undefined, null);
    expect(currentHook.notes[0].id).toBe("earlier");
    expect(currentHook.actionSyncState).toBeUndefined();
    expect(currentHook.isAuthenticated).toBe(false);
    expect(currentHook.isSupabaseConfigured).toBe(false);
    expect(currentHook.syncStatus.mode).toBe("local-only");
    expect(currentHook.authEmail).toBeNull();
    expect(currentHook.userId).toBe("local-user");
    await act(async () => { currentHook.addNote(); });
    await settleInitialSave();
    await act(async () => {
      await currentHook.captureTask("2026-08-01", "guest task");
      await currentHook.manualSync();
      await expect(currentHook.signIn("other@example.test", "test")).rejects.toThrow("SOMA");
      await expect(currentHook.saveSupabaseConfig({
        supabaseUrl: "https://other.example.test", supabaseAnonKey: "test",
      })).rejects.toThrow("기기");
      await currentHook.signOut();
      await vi.advanceTimersByTimeAsync(20000);
    });
    expect(storage.saved.at(-1)?.syncState).toEqual(queued.syncState);
    expect(configReads).not.toHaveBeenCalledWith(configKey);
    expect(browserStorage.getItem(configKey)).toBe(savedConfig);
    await act(async () => { renderer?.unmount(); renderer = null; });
    const oldClient = new FakeSyncClient();
    oldClient.authState = { userId: "user-a", email: "prior@example.test" };
    await renderHook(storage, oldClient);
    await settleInitialSave();
    expect(currentHook.notes).toHaveLength(2);
    expect(currentHook.tasks[0].text).toBe("guest task");
    expect(currentHook.isAuthenticated).toBe(false);
    expect(oldClient.trace).toEqual([]);
    expect(storage.saved.at(-1)?.syncState).toEqual(queued.syncState);
  });

  it("does not enqueue new guest records for upload by an older client", async () => {
    edition.hosted = true;
    const storage = new RestartStorage(createEmptySnapshot());
    await renderHook(storage, undefined, null);
    await act(async () => { await currentHook.captureMemo("2026-08-01", "guest", "on device"); });
    const saved = storage.saved.at(-1)!;
    expect(saved.notes[0].title).toBe("guest");
    const reopened = initializeSyncState(saved, { backend: "legacy", userId: "old-id" }, device.id);
    expect(reopened.syncState?.pending).toEqual([]);
  });

  it("reports a device storage failure and blocks writes and sync", async () => {
    vi.mocked(getOrCreateDevice).mockRejectedValueOnce(new Error("device storage unavailable"));
    const storage: StorageAdapter = {
      load: vi.fn(async () => createEmptySnapshot()),
      save: vi.fn(async () => undefined),
    };
    const syncClient = new FakeSyncClient();

    const result = await renderHook(storage, syncClient);
    expect(result.isReady).toBe(false);
    expect(result.saveState).toBe("error");
    expect(result.error).toBe("device storage unavailable");
    await act(async () => {
      result.addNote();
      await result.manualSync();
    });
    expect(currentHook.notes).toHaveLength(0);
    expect(syncClient.trace).toEqual([]);
    expect(storage.load).not.toHaveBeenCalled();
    expect(storage.save).not.toHaveBeenCalled();
  });

  it("keeps read errors visible and blocks local writes, sign-in, manual and resumed sync, and finance reads", async () => {
    const events = new EventTarget();
    window.addEventListener = events.addEventListener.bind(events);
    window.removeEventListener = events.removeEventListener.bind(events);
    const storage: StorageAdapter = {
      load: vi.fn(async () => {
        throw new Error("local read failed");
      }),
      save: vi.fn(async () => undefined),
    };
    const syncClient = new FakeSyncClient();
    const financeRead = vi.spyOn(syncClient, "getFinanceDailySummaries");

    await renderHook(storage, syncClient, null);
    await act(async () => {
      currentHook.addNote();
      await expect(currentHook.captureTask("2026-08-01", "blocked")).rejects.toThrow();
      await expect(currentHook.signIn("user@example.com", "password")).rejects.toThrow("로컬");
      await expect(currentHook.loadFinanceDailySummaries("2026-08-01", "2026-08-31")).rejects.toThrow("로컬");
      await currentHook.manualSync();
      events.dispatchEvent(new Event("blur"));
      events.dispatchEvent(new Event("focus"));
      events.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(15_000);
    });

    expect(currentHook.isReady).toBe(false);
    expect(currentHook.isAuthenticated).toBe(false);
    expect(currentHook.saveState).toBe("error");
    expect(currentHook.error).toBe("local read failed");
    expect(currentHook.notes).toHaveLength(0);
    expect(syncClient.trace).toEqual([]);
    expect(financeRead).not.toHaveBeenCalled();
    expect(storage.load).toHaveBeenCalledTimes(1);
    expect(storage.save).not.toHaveBeenCalled();
  });

  it("hydrates local data before saving and selects the newest visible note", async () => {
    const trace: string[] = [];
    vi.mocked(getOrCreateDevice).mockImplementation(async () => {
      trace.push("device");
      return device;
    });
    const olderNote = createNote("older", "2026-07-31T00:00:00.000Z");
    const newerNote = createNote("newer", "2026-08-01T00:00:00.000Z");
    const storage = new MemoryStorage(
      { ...createEmptySnapshot(), notes: [olderNote, newerNote] },
      trace,
    );
    const syncClient = new FakeSyncClient(trace);

    const result = await renderHook(storage, syncClient);

    expect(trace.indexOf("device")).toBeGreaterThanOrEqual(0);
    expect(trace.indexOf("load")).toBeGreaterThan(trace.indexOf("device"));
    expect(trace.indexOf("auth")).toBeGreaterThan(trace.indexOf("load"));
    expect(trace.indexOf("pull")).toBeGreaterThan(trace.indexOf("auth"));
    expect(result.isReady).toBe(true);
    expect(result.notes.map((note) => note.id)).toEqual(["newer", "older"]);
    expect(result.selectedNoteId).toBe("newer");
    expect(storage.saved[0].devices).toContainEqual(device);
  });

  it("debounces rapid changes and pushes only the latest snapshot", async () => {
    const storage = new MemoryStorage(createEmptySnapshot());
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);
    await settleInitialSave();
    storage.saved.length = 0;
    syncClient.pushSnapshots.length = 0;

    await act(async () => {
      currentHook.addNote();
    });
    await act(async () => {
      currentHook.addNote();
      await vi.advanceTimersByTimeAsync(399);
    });

    expect(storage.saved).toHaveLength(0);
    expect(syncClient.pushSnapshots).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await flushEffects();
    });

    expect(storage.saved).toHaveLength(1);
    expect(syncClient.pushSnapshots).toHaveLength(1);
    expect(syncClient.pushSnapshots[0].notes).toHaveLength(2);
  });

  it("applies the authoritative server value to the runtime snapshot", async () => {
    const equalUpdatedAt = "2026-08-01T00:00:02.000Z";
    const localNote = {
      ...createNote("note-1", equalUpdatedAt),
      content: "local value",
    };
    const serverSnapshot = {
      ...createEmptySnapshot(),
      notes: [
        {
          ...localNote,
          content: "server value",
        },
      ],
    };
    const storage = new MemoryStorage({
      ...createEmptySnapshot(),
      notes: [localNote],
    });
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);
    await settleInitialSave();
    syncClient.pushResultSnapshot = serverSnapshot;

    await act(async () => {
      currentHook.addNote();
      await vi.advanceTimersByTimeAsync(400);
      await flushEffects();
    });

    expect(
      currentHook.notes.find((note) => note.id === "note-1")?.content,
    ).toBe("server value");
  });

  it("keeps a newer local edit made while the push is in flight", async () => {
    const localNote = {
      ...createNote("note-1", "2026-08-01T00:00:01.000Z"),
      content: "initial",
    };
    const serverSnapshot = {
      ...createEmptySnapshot(),
      notes: [
        {
          ...localNote,
          content: "server value",
          updatedAt: "2026-08-01T00:00:02.000Z",
        },
      ],
    };
    const storage = new MemoryStorage({
      ...createEmptySnapshot(),
      notes: [localNote],
    });
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);
    await settleInitialSave();
    syncClient.pushResultSnapshot = serverSnapshot;
    let releasePush!: () => void;
    syncClient.pushGate = new Promise<void>((resolve) => {
      releasePush = resolve;
    });

    vi.setSystemTime(new Date("2026-08-01T00:00:02.000Z"));
    await act(async () => {
      currentHook.updateSelectedNoteContent("first push");
      await vi.advanceTimersByTimeAsync(400);
      await flushEffects();
    });

    vi.setSystemTime(new Date("2026-08-01T00:00:03.000Z"));
    await act(async () => {
      currentHook.updateSelectedNoteContent("latest local");
      await flushEffects();
    });

    await act(async () => {
      releasePush();
      await flushEffects();
    });

    expect(
      currentHook.notes.find((note) => note.id === "note-1")?.content,
    ).toBe("latest local");
  });

  it("serializes automatic and manual sync while preserving an edit in flight", async () => {
    const storage = new MemoryStorage(createEmptySnapshot());
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);
    await settleInitialSave();
    syncClient.trace.length = 0;
    syncClient.pushSnapshots.length = 0;
    syncClient.maxConcurrentRemoteOperations = 0;

    let releaseFirstPush!: () => void;
    syncClient.pushGate = new Promise<void>((resolve) => {
      releaseFirstPush = resolve;
    });

    await act(async () => {
      currentHook.addNote();
      await vi.advanceTimersByTimeAsync(400);
      await flushEffects();
    });

    expect(syncClient.activeRemoteOperations).toBe(1);
    expect(syncClient.trace).toEqual(["push"]);

    let manualSyncPromise!: Promise<void>;
    await act(async () => {
      manualSyncPromise = currentHook.manualSync();
      await flushEffects();
    });
    await act(async () => {
      currentHook.addNote();
      await flushEffects();
    });

    expect(syncClient.activeRemoteOperations).toBe(1);
    expect(syncClient.maxConcurrentRemoteOperations).toBe(1);
    expect(syncClient.trace).toEqual(["push"]);

    await act(async () => {
      releaseFirstPush();
      await manualSyncPromise;
      await flushEffects();
    });

    expect(syncClient.maxConcurrentRemoteOperations).toBe(1);
    expect(syncClient.trace.slice(0, 3)).toEqual(["push", "pull", "push"]);
    expect(syncClient.pushSnapshots.at(-1)?.notes).toHaveLength(2);
    expect(currentHook.notes).toHaveLength(2);
  });

  it("keeps offline edits locally and retries pull then push after reconnect", async () => {
    const trace: string[] = [];
    const storage = new MemoryStorage(createEmptySnapshot(), trace);
    const syncClient = new FakeSyncClient(trace);
    await renderHook(storage, syncClient);
    await settleInitialSave();
    storage.saved.length = 0;
    syncClient.pushSnapshots.length = 0;

    syncClient.status = {
      ...syncedStatus,
      mode: "offline",
      label: "offline",
      detail: "offline",
      isOnline: false,
    };
    await act(async () => {
      currentHook.addNote();
      await vi.advanceTimersByTimeAsync(400);
      await flushEffects();
    });

    expect(storage.saved.at(-1)?.notes).toHaveLength(1);
    expect(syncClient.pushSnapshots.at(-1)?.notes).toHaveLength(1);

    syncClient.status = syncedStatus;
    await act(async () => {
      await currentHook.manualSync();
      await flushEffects();
    });

    const pullIndex = syncClient.trace.lastIndexOf("pull");
    const pushIndex = syncClient.trace.lastIndexOf("push");
    const saveIndex = syncClient.trace.lastIndexOf("save");
    expect(pullIndex).toBeLessThan(pushIndex);
    expect(saveIndex).toBeLessThan(pushIndex);
    expect(storage.saved.at(-1)?.syncState?.pending).toHaveLength(1);
    expect(syncClient.pushSnapshots.at(-1)?.notes).toHaveLength(1);
  });

  it("does not push after a failed pull and leaves the error retryable", async () => {
    const storage = new MemoryStorage(createEmptySnapshot());
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);
    await settleInitialSave();
    const pushCount = syncClient.pushSnapshots.length;
    syncClient.status = {
      ...syncedStatus,
      mode: "error",
      label: "error",
      detail: "pull failed",
    };

    await act(async () => {
      await currentHook.manualSync();
      await flushEffects();
    });

    expect(syncClient.pushSnapshots).toHaveLength(pushCount);
    expect(currentHook.error).toBe("pull failed");
    expect(currentHook.saveState).toBe("error");
  });

  it("applies realtime snapshots, saves them, and cleans up subscriptions", async () => {
    const storage = new MemoryStorage(createEmptySnapshot());
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);
    await settleInitialSave();
    storage.saved.length = 0;
    const realtimeSnapshot = {
      ...createEmptySnapshot(),
      notes: [createNote("remote", "2026-08-01T01:00:00.000Z")],
    };

    await act(async () => {
      syncClient.realtimeOptions?.onSnapshot(realtimeSnapshot, syncedStatus);
      await flushEffects();
    });

    expect(currentHook.notes.map((note) => note.id)).toEqual(["remote"]);
    expect(syncClient.realtimeOptions?.getSnapshot().notes[0].id).toBe("remote");
    expect(storage.saved[0].notes[0].id).toBe("remote");

    await act(async () => {
      renderer?.unmount();
      renderer = null;
      await flushEffects();
    });

    expect(syncClient.realtimeUnsubscribeCount).toBe(1);
    expect(syncClient.heartbeatUnsubscribeCount).toBe(1);
  });

  it("saves the pulled checkpoint before pushing and applies the pulled snapshot", async () => {
    const trace: string[] = [];
    const storage = new MemoryStorage(createEmptySnapshot(), trace);
    const syncClient = new FakeSyncClient(trace);
    await renderHook(storage, syncClient);
    await settleInitialSave();
    trace.length = 0;
    syncClient.pullSnapshot = {
      ...createEmptySnapshot(),
      notes: [createNote("pulled", "2026-08-01T02:00:00.000Z")],
    };

    await act(async () => {
      await currentHook.manualSync();
      await flushEffects();
    });

    const pullIndex = trace.indexOf("pull");
    const pushIndex = trace.indexOf("push");
    expect(pullIndex).toBeLessThan(pushIndex);
    expect(trace.slice(pullIndex + 1, pushIndex)).toContain("save");
    expect(currentHook.notes[0].id).toBe("pulled");
  });

  it("refreshes active devices immediately and every fifteen seconds", async () => {
    const storage = new MemoryStorage(createEmptySnapshot());
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);
    const initialCalls = syncClient.activeDeviceCalls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
      await flushEffects();
    });

    expect(initialCalls).toBeGreaterThanOrEqual(1);
    expect(syncClient.activeDeviceCalls.length).toBeGreaterThan(initialCalls);
  });

  it("keeps legacy Fitness records available as local archive compatibility data", async () => {
    const archivedWorkout = makeWorkoutRecord();
    const archivedMeal = makeMealRecord();
    const archivedWeight = makeWeightRecord();
    const storage = new MemoryStorage({
      ...createEmptySnapshot(),
      workoutRecords: [archivedWorkout],
      mealRecords: [archivedMeal],
      weightRecords: [archivedWeight],
    });

    await renderHook(storage, new FakeSyncClient());

    expect(currentHook.workoutRecords).toEqual([archivedWorkout]);
    expect(currentHook.mealRecords).toEqual([archivedMeal]);
    expect(currentHook.weightRecords).toEqual([archivedWeight]);
  });
  it("exposes Fitness projections as read-only data without canonical write actions", async () => {
    const projection: FitnessSummaryProjectionV2 = {
      id: "fitness-session-1",
      sourceFitnessSessionId: "fitness-session-1",
      date: "2026-08-01",
      completionStatus: "completed",
      chestSets: 14,
      backSets: 0,
      legsSets: 0,
      shouldersSets: 0,
      absSets: 0,
      tricepsSets: 0,
      bicepsSets: 0,
      totalDurationSeconds: 3_600,
      cardioDurationSeconds: null,
      contractVersion: 2,
      createdAt: "2026-08-01T00:00:00.000Z",
      updatedAt: "2026-08-01T00:00:00.000Z",
      deletedAt: null,
      deviceId: "device-a",
      isBackfilled: false,
      backfilledAt: null,
      backfillReason: null,
    };
    const storage = new MemoryStorage({
      ...createEmptySnapshot(),
      fitnessSummaryProjections: [projection],
    });
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);

    expect(currentHook.fitnessSummaryProjections).toEqual([projection]);
    expect("addWorkoutRecord" in currentHook).toBe(false);
    expect("addMealRecord" in currentHook).toBe(false);
    expect("addWeightRecord" in currentHook).toBe(false);
    expect("deleteWorkoutRecord" in currentHook).toBe(false);
    expect("deleteMealRecord" in currentHook).toBe(false);
    expect("deleteWeightRecord" in currentHook).toBe(false);
  });

  it("binds the signed-in user and keeps that binding after sign-out", async () => {
    browserStorage.setItem(
      "localsyncmemo:supabase-config:v2",
      JSON.stringify({
        version: 2,
        config: {
          supabaseUrl: "https://example.supabase.co",
          supabaseAnonKey: "anon-key",
          boundUserId: "",
        },
      }),
    );
    const storage = new MemoryStorage(createEmptySnapshot());
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);

    await act(async () => {
      await currentHook.saveSupabaseConfig({
        supabaseUrl: "https://example.supabase.co",
        supabaseAnonKey: "anon-key",
      });
      await currentHook.signIn("user@example.com", "password");
      await flushEffects();
    });

    expect(currentHook.isAuthenticated).toBe(true);
    const boundConfig = JSON.parse(
      browserStorage.getItem("localsyncmemo:supabase-config:v2") ?? "{}",
    ) as { config?: { boundUserId?: string } };
    expect(boundConfig.config?.boundUserId).toBe("user-a");

    await act(async () => {
      await currentHook.signOut();
      await flushEffects();
    });

    expect(currentHook.isAuthenticated).toBe(false);
    const retainedConfig = JSON.parse(
      browserStorage.getItem("localsyncmemo:supabase-config:v2") ?? "{}",
    ) as { config?: { boundUserId?: string } };
    expect(retainedConfig.config?.boundUserId).toBe("user-a");
  });

  it("rehydrates local mode and resumes saving after sign-out", async () => {
    const storage = new MemoryStorage(createEmptySnapshot());
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient, null);
    await settleInitialSave();

    await act(async () => {
      await currentHook.saveSupabaseConfig({
        supabaseUrl: "https://example.supabase.co",
        supabaseAnonKey: "anon-key",
      });
      await flushEffects();
    });
    await act(async () => {
      await currentHook.signIn("user@example.com", "password");
      await flushEffects(16);
    });

    expect(currentHook.isAuthenticated).toBe(true);
    expect(currentHook.isReady).toBe(true);
    storage.saved.length = 0;

    await act(async () => {
      await currentHook.signOut();
      await flushEffects(16);
    });

    expect(currentHook.isAuthenticated).toBe(false);
    expect(currentHook.isReady).toBe(true);

    await act(async () => {
      currentHook.addNote();
      await vi.advanceTimersByTimeAsync(400);
      await flushEffects();
    });

    expect(storage.saved.at(-1)?.notes).toHaveLength(1);
  });

  it("preserves a same-clock edit during push and acknowledges only the captured revision", async () => {
    const note = createNote("note", "2026-08-01T00:00:00.000Z");
    const storage = new RestartStorage(checkpoint({ ...createEmptySnapshot(), notes: [note] }));
    const syncClient = new FakeSyncClient();
    syncClient.acknowledgeSent = true;
    await renderHook(storage, syncClient);
    await settleInitialSave();
    let release!: () => void;
    syncClient.pushGate = new Promise<void>((resolve) => { release = resolve; });
    await act(async () => {
      currentHook.updateSelectedNoteContent("sent");
      await vi.advanceTimersByTimeAsync(400);
      await flushEffects();
    });
    const sending = storage.saved.at(-1)!;
    const sentRevision = sending.syncState!.pending[0].revision;
    syncClient.pushResultSnapshot = sending;
    vi.setSystemTime(new Date(sending.notes[0].updatedAt));
    await act(async () => {
      currentHook.updateSelectedNoteContent("edited during push");
      await flushEffects();
    });
    await act(async () => { release(); await flushEffects(24); });
    expect(currentHook.notes[0].content).toBe("edited during push");
    expect(storage.saved.at(-1)?.syncState?.pending[0].revision).toBeGreaterThan(sentRevision);
    expect(storage.saved.at(-1)?.notes[0].updatedAt).toBe(sending.notes[0].updatedAt);
    syncClient.pushResultSnapshot = undefined;
    await settleInitialSave();
    expect(syncClient.pushSnapshots.at(-1)?.notes[0].content).toBe("edited during push");
    expect(storage.saved.at(-1)?.syncState?.pending).toEqual([]);
  });

  it("persists quick notes, tasks and pending revisions before the debounce or an immediate restart", async () => {
    const storage = new RestartStorage(checkpoint());
    await renderHook(storage, new FakeSyncClient());
    await settleInitialSave();
    await act(async () => {
      await currentHook.captureMemo("2026-08-01", "quick memo", "new content");
      await currentHook.captureTask("2026-08-01", "quick task");
    });
    const saved = storage.saved.at(-1)!;
    const note = saved.notes.find(row => row.title === "quick memo")!;
    const task = saved.tasks.find(row => row.text === "quick task")!;
    expect(saved.syncState?.pending.map(row => row.id)).toEqual(expect.arrayContaining([note.id, task.id]));
    await act(async () => { renderer?.unmount(); renderer = null; });
    await renderHook(storage, new FakeSyncClient());
    expect(currentHook.notes.filter(row => row.id === note.id)).toHaveLength(1);
    expect(currentHook.tasks.filter(row => row.id === task.id)).toHaveLength(1);
  });

  it("resumes once after a background transition and restores pull, heartbeat and live subscriptions", async () => {
    const events = new EventTarget();
    window.addEventListener = events.addEventListener.bind(events);
    window.removeEventListener = events.removeEventListener.bind(events);
    const trace: string[] = [];
    const client = new FakeSyncClient(trace);
    await renderHook(new RestartStorage(checkpoint()), client);
    await settleInitialSave();
    trace.length = 0;
    await act(async () => {
      events.dispatchEvent(new Event("blur"));
      events.dispatchEvent(new Event("focus"));
      events.dispatchEvent(new Event("focus"));
      events.dispatchEvent(new Event("online"));
      await flushEffects(40);
    });
    expect(trace.filter(step => step === "pull")).toHaveLength(1);
    expect(trace.indexOf("push")).toBeGreaterThan(trace.indexOf("pull"));
    expect(trace.filter(step => step === "realtime")).toHaveLength(1);
    expect(trace.filter(step => step === "heartbeat")).toHaveLength(1);
    expect(client.realtimeUnsubscribeCount).toBe(1);
  });

  it("keeps a failed quick capture retryable without publishing a duplicate", async () => {
    const storage = new RestartStorage(checkpoint());
    await renderHook(storage, new FakeSyncClient());
    await settleInitialSave();
    vi.spyOn(storage, "save").mockRejectedValueOnce(new Error("disk full"));
    await act(async () => {
      await expect(currentHook.captureTask("2026-08-01", "try again")).rejects.toThrow("disk full");
    });
    expect(currentHook.tasks.some(row => row.text === "try again")).toBe(false);
    await act(async () => { await currentHook.captureTask("2026-08-01", "try again"); });
    expect(storage.saved.at(-1)?.tasks.filter(row => row.text === "try again")).toHaveLength(1);
  });

  it("durably saves partial acknowledgments on error and retries the remaining revision after restart", async () => {
    const storage = new RestartStorage(checkpoint());
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);
    await settleInitialSave();
    await act(async () => { currentHook.addNote(); currentHook.addNote(); await flushEffects(); });
    const current = syncClient.realtimeOptions!.getSnapshot();
    syncClient.pushAcknowledged = [current.syncState!.pending[0]];
    syncClient.status = { ...syncedStatus, mode: "error", label: "error", detail: "partial write failed" };
    // Manual sync's pull succeeds; only the push reports partial failure.
    const pull = syncClient.pull.bind(syncClient);
    syncClient.pull = async (local, context) => {
      syncClient.status = syncedStatus;
      return pull(local, context);
    };
    const push = syncClient.push.bind(syncClient);
    syncClient.push = async (local, context) => {
      syncClient.status = { ...syncedStatus, mode: "error", label: "error", detail: "partial write failed" };
      return push(local, context);
    };
    await act(async () => { await currentHook.manualSync(); await flushEffects(24); });
    expect(currentHook.error).toBe("partial write failed");
    expect(storage.saved.at(-1)?.syncState?.pending).toEqual([current.syncState!.pending[1]]);
    await act(async () => { renderer?.unmount(); renderer = null; await flushEffects(); });
    const restarted = new FakeSyncClient();
    restarted.acknowledgeSent = true;
    await renderHook(storage, restarted);
    await settleInitialSave();
    expect(restarted.pushSnapshots[0].syncState?.pending).toEqual([current.syncState!.pending[1]]);
    expect(storage.saved.at(-1)?.syncState?.pending).toEqual([]);
  });

  it("does not advance a pull cursor when its local save fails and replays it after restart", async () => {
    let failCheckpoint = true;
    class FailingStorage extends RestartStorage {
      async save(snapshot: LocalDataSnapshot) {
        if (failCheckpoint && snapshot.syncState?.cursor?.revision === "7") throw new Error("checkpoint save failed");
        await super.save(snapshot);
      }
    }
    const storage = new FailingStorage(checkpoint());
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);
    await settleInitialSave();
    const local = syncClient.realtimeOptions!.getSnapshot();
    const remote = { ...local, notes: [createNote("remote", "2026-08-02T00:00:00Z")],
      syncState: { ...local.syncState!, cursor: { epoch: "epoch", revision: "7" } } };
    syncClient.pullSnapshot = remote;
    await act(async () => { await currentHook.manualSync(); await flushEffects(24); });
    expect(currentHook.error).toBe("checkpoint save failed");
    expect(syncClient.realtimeOptions!.getSnapshot().syncState?.cursor?.revision).toBe("0");
    expect(storage.saved.at(-1)?.syncState?.cursor?.revision).toBe("0");
    expect(currentHook.notes).toEqual([]);
    expect(syncClient.pushSnapshots).toEqual([]);
    await act(async () => { renderer?.unmount(); renderer = null; await flushEffects(); });
    failCheckpoint = false;
    const restarted = new FakeSyncClient();
    restarted.pullSnapshot = remote;
    await renderHook(storage, restarted);
    expect(storage.saved.at(-1)?.syncState?.cursor?.revision).toBe("7");
    expect(currentHook.notes[0].id).toBe("remote");
  });

  it("retries an acknowledgment and post-write cursor together after a local checkpoint failure", async () => {
    let failCheckpoint = true;
    class FailingStorage extends RestartStorage {
      async save(snapshot: LocalDataSnapshot) {
        if (failCheckpoint && snapshot.syncState?.cursor?.revision === "8") throw new Error("combined checkpoint failed");
        await super.save(snapshot);
      }
    }
    const storage = new FailingStorage(checkpoint());
    const syncClient = new FakeSyncClient();
    syncClient.acknowledgeSent = true;
    await renderHook(storage, syncClient);
    await settleInitialSave();
    await act(async () => { currentHook.addNote(); await flushEffects(); });
    const dirty = syncClient.realtimeOptions!.getSnapshot();
    const confirmed = { ...dirty, syncState: { ...dirty.syncState!, pending: [] } };
    syncClient.pushResultSnapshot = dirty;
    syncClient.pushReceived = { base: confirmed,
      snapshot: { ...confirmed, syncState: { ...confirmed.syncState!, cursor: { epoch: "epoch", revision: "8" } } } };
    await settleInitialSave();
    expect(currentHook.error).toBe("combined checkpoint failed");
    expect(storage.saved.at(-1)?.syncState?.cursor?.revision).toBe("0");
    expect(storage.saved.at(-1)?.syncState?.pending).toHaveLength(1);
    expect(syncClient.realtimeOptions!.getSnapshot().syncState?.pending).toHaveLength(1);
    failCheckpoint = false;
    await act(async () => { await currentHook.manualSync(); await flushEffects(24); });
    expect(storage.saved.at(-1)?.syncState?.cursor?.revision).toBe("8");
    expect(storage.saved.at(-1)?.syncState?.pending).toEqual([]);
  });

  it("rebases an edit made during a delayed acknowledgment save", async () => {
    let delayAcknowledgment = false;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    class DelayedStorage extends RestartStorage {
      async save(snapshot: LocalDataSnapshot) {
        if (delayAcknowledgment && snapshot.notes.length && !snapshot.syncState?.pending.length) {
          delayAcknowledgment = false;
          await gate;
        }
        await super.save(snapshot);
      }
    }
    const storage = new DelayedStorage(checkpoint());
    const syncClient = new FakeSyncClient();
    syncClient.acknowledgeSent = true;
    await renderHook(storage, syncClient);
    await settleInitialSave();
    delayAcknowledgment = true;
    await act(async () => { currentHook.addNote(); await vi.advanceTimersByTimeAsync(400); await flushEffects(); });
    expect(syncClient.pushSnapshots).toHaveLength(1);
    const sentRevision = syncClient.pushSnapshots[0].syncState!.pending[0].revision;
    await act(async () => { currentHook.updateSelectedNoteContent("while saving"); await flushEffects(); });
    await act(async () => { release(); await flushEffects(24); });
    expect(currentHook.notes[0].content).toBe("while saving");
    expect(storage.saved.at(-1)?.notes[0].content).toBe("while saving");
    expect(storage.saved.at(-1)?.syncState?.pending[0].revision).toBeGreaterThan(sentRevision);
  });

  it("does not roll back a cursor or unrelated source views from a queued realtime cache", async () => {
    const weight = makeWeightRecord({ sourceApp: "fitness", weightKg: 70 });
    const local = checkpoint({ ...createEmptySnapshot(), fitnessWeightRecords: [weight] });
    const storage = new RestartStorage(local);
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);
    await settleInitialSave();
    const realtime = syncClient.realtimeOptions!;
    const old = realtime.getSnapshot();
    syncClient.pullSnapshot = { ...old,
      fitnessWeightRecords: [{ ...weight, weightKg: 71, updatedAt: "2026-08-02T00:00:00Z" }],
      syncState: { ...old.syncState!, cursor: { epoch: "epoch", revision: "9" } } };
    await act(async () => { await currentHook.manualSync(); await flushEffects(24); });
    await act(async () => {
      realtime.onSnapshot({ ...old, notes: [createNote("realtime", "2026-08-03T00:00:00Z")] }, syncedStatus);
      await flushEffects(24);
    });
    expect(storage.saved.at(-1)?.syncState?.cursor?.revision).toBe("9");
    expect(storage.saved.at(-1)?.fitnessWeightRecords?.[0].weightKg).toBe(71);
  });

  it("rejects an existing queue owned by another account before changing the config binding", async () => {
    const local = checkpoint({ ...createEmptySnapshot(), notes: [createNote("local", "2026-08-01T00:00:00Z")] });
    const storage = new RestartStorage(local);
    const syncClient = new FakeSyncClient();
    syncClient.authState = { userId: "user-b", email: "other@example.com" };
    await renderHook(storage, syncClient, null);
    expect(syncClient.trace).toContain("signOut");
    expect(syncClient.trace).not.toContain("pull");
    expect(currentHook.error).toContain("다른 계정");
    expect(currentHook.notes[0].id).toBe("local");
    expect(currentHook.supabaseConfig.boundUserId).toBe("");
  });

  it("rejects a sign-in that conflicts with the persisted user binding", async () => {
    browserStorage.setItem(
      "localsyncmemo:supabase-config:v2",
      JSON.stringify({
        version: 2,
        config: {
          supabaseUrl: "https://example.supabase.co",
          supabaseAnonKey: "anon-key",
          boundUserId: "user-b",
        },
      }),
    );
    const storage = new MemoryStorage(createEmptySnapshot());
    const syncClient = new FakeSyncClient();
    await renderHook(storage, syncClient);

    await act(async () => {
      await currentHook.saveSupabaseConfig({
        supabaseUrl: "https://example.supabase.co",
        supabaseAnonKey: "anon-key",
      });
      await flushEffects();
    });

    await expect(
      act(async () => {
        await currentHook.signIn("other@example.com", "password");
      }),
    ).rejects.toThrow("다른 계정에 연결되어 있습니다");
    expect(syncClient.trace).toContain("signOut");
    expect(currentHook.isAuthenticated).toBe(false);
  });
});
