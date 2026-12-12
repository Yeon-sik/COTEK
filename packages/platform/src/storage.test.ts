import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { STORAGE_KEY } from "@personal-os/data/storage";
import { makeNote, makeSnapshot, makeTask } from "@personal-os/data/testing";
import { getOrCreateDevice } from "./device";
import { NativeSnapshotStorage } from "./storage";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
let values: Map<string, string>;
beforeEach(() => {
  values = new Map();
  invoke.mockReset();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  } });
});
afterEach(() => vi.unstubAllGlobals());

const deviceKey = "localsyncmemo:device:v1";
const existingDevice = { id: "original-device", name: "Offline device", lastSeenAt: "2026-01-01T00:00:00Z", appVersion: null };

it.each(["native", "legacy cache"])("retains the %s device ID when the WebView quota is full", async source => {
  values.set(deviceKey, JSON.stringify({ ...existingDevice, id: source === "native" ? "stale-cache" : existingDevice.id }));
  invoke.mockResolvedValueOnce(source === "native" ? existingDevice : null).mockResolvedValueOnce(undefined);
  vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new DOMException("Full", "QuotaExceededError"); });

  const device = await getOrCreateDevice();

  expect(device).toMatchObject({ id: existingDevice.id, name: existingDevice.name });
  expect(device.lastSeenAt).not.toBe(existingDevice.lastSeenAt);
  expect(invoke).toHaveBeenLastCalledWith("save_persisted_device", { device });
});

it("creates a native device when WebView storage access is denied", async () => {
  vi.stubGlobal("window", { get localStorage() { throw new DOMException("Denied", "SecurityError"); } });
  invoke.mockResolvedValueOnce(null).mockResolvedValueOnce(undefined);

  const device = await getOrCreateDevice();

  expect(device.id).toBeTruthy();
  expect(invoke).toHaveBeenLastCalledWith("save_persisted_device", { device });
});

it("continues to persist device identity using only browser storage and surfaces its write failures", async () => {
  invoke.mockRejectedValue(new Error("No native bridge"));
  const device = await getOrCreateDevice();
  expect((await getOrCreateDevice()).id).toBe(device.id);
  vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new DOMException("Full", "QuotaExceededError"); });
  await expect(getOrCreateDevice()).rejects.toMatchObject({ name: "QuotaExceededError" });
});

it("imports the previous web envelope including IDs and leaves the original readable", async () => {
  const previous = makeSnapshot({ notes: [makeNote()], tasks: [makeTask()] });
  values.set(STORAGE_KEY, JSON.stringify({ version: 2, snapshot: previous }));
  invoke.mockResolvedValueOnce(null).mockResolvedValueOnce(1);
  const storage = new NativeSnapshotStorage();
  const snapshot = await storage.load();
  expect(invoke).toHaveBeenLastCalledWith("save_local_snapshot", { expectedRevision: 0, snapshot });
  expect(snapshot.notes[0].id).toBe(previous.notes[0].id);
  expect(snapshot.tasks[0].id).toBe(previous.tasks[0].id);
  expect(JSON.parse(values.get(STORAGE_KEY)!).snapshot).toEqual(snapshot);
});

it("leaves the WebView mirror untouched and revokes the previous revision on a damaged checkpoint", async () => {
  const intact = makeSnapshot({ notes: [makeNote()] });
  const storage = new NativeSnapshotStorage();
  invoke.mockResolvedValueOnce({ version: 2, revision: 1, snapshot: intact });
  await storage.load();
  const mirror = values.get(STORAGE_KEY);
  const damaged = { ...intact, notes: [...intact.notes, { ...makeNote({ id: "damaged" }), content: 42 }] };
  invoke.mockResolvedValueOnce({ version: 2, revision: 2, snapshot: damaged });
  await expect(storage.load()).rejects.toThrow("복구");
  await expect(storage.save(makeSnapshot())).rejects.toThrow("먼저");
  expect(values.get(STORAGE_KEY)).toBe(mirror);
  expect(invoke.mock.calls.map(([name]) => name)).toEqual(["load_local_snapshot", "load_local_snapshot"]);
});

it("does not initialize a native checkpoint from a damaged WebView snapshot", async () => {
  const raw = JSON.stringify({ version: 2, snapshot: { notes: {} } });
  values.set(STORAGE_KEY, raw);
  invoke.mockResolvedValueOnce(null);
  const storage = new NativeSnapshotStorage();
  await expect(storage.load()).rejects.toThrow("복구");
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(values.get(STORAGE_KEY)).toBe(raw);
});

it("recovers from a stale WebView on restart and surfaces native write conflicts", async () => {
  const native = makeSnapshot({ notes: [makeNote({ content: "saved before termination" })] });
  values.set(STORAGE_KEY, JSON.stringify({ version: 2, snapshot: makeSnapshot() }));
  invoke.mockResolvedValueOnce({ version: 2, revision: 8, snapshot: native });
  const storage = new NativeSnapshotStorage();
  const recovered = await storage.load();
  expect(recovered.notes[0].content).toBe("saved before termination");
  invoke.mockRejectedValueOnce("stale writer");
  await expect(storage.save(makeSnapshot())).rejects.toThrow("stale writer");
  expect(invoke).toHaveBeenLastCalledWith("save_local_snapshot", { expectedRevision: 8, snapshot: makeSnapshot() });
  expect(JSON.parse(values.get(STORAGE_KEY)!).snapshot.notes).toEqual(recovered.notes);
});
