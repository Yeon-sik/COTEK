import { afterEach, expect, it, vi } from "vitest";
import { listenForDesktopQuickCaptureOpen, type NativeEntryAction } from "./quickCapture";

const native = vi.hoisted(() => ({
  capabilities: vi.fn(),
  invoke: vi.fn(),
  listen: vi.fn(),
}));
vi.mock("@personal-os/platform/capabilities", () => ({ getPlatformCapabilities: native.capabilities }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: native.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: native.listen }));

afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

it("delivers a cold launch route even when React remounts during the native read", async () => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", new EventTarget());
  native.capabilities.mockReturnValue({ isIOS: true });
  let complete!: (actions: NativeEntryAction[]) => void;
  native.invoke.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; })).mockResolvedValue([]);
  const first = vi.fn();
  const removeFirst = await listenForDesktopQuickCaptureOpen(first);
  await vi.waitFor(() => expect(native.invoke).toHaveBeenCalledOnce());
  removeFirst();
  complete(["today-records"]);
  const next = vi.fn();
  const removeNext = await listenForDesktopQuickCaptureOpen(next);
  await vi.waitFor(() => expect(next).toHaveBeenCalledWith("today-records"));
  native.invoke.mockResolvedValueOnce(["quick-capture"]);
  window.dispatchEvent(new Event("personal-os-quick-capture"));
  await vi.waitFor(() => expect(next).toHaveBeenCalledWith("quick-capture"));
  removeNext();
  expect(first).not.toHaveBeenCalled();
  expect(next).toHaveBeenCalledTimes(2);
});

it("preserves the Windows tray/shortcut capture route", async () => {
  native.capabilities.mockReturnValue({ isIOS: false, isTauriDesktop: true });
  const remove = vi.fn();
  native.listen.mockResolvedValue(remove);
  const onEntry = vi.fn();
  const unlisten = await listenForDesktopQuickCaptureOpen(onEntry);
  const [event, fire] = native.listen.mock.calls[0];
  expect(event).toBe("quick-capture:open");
  fire({ payload: null });
  expect(onEntry).toHaveBeenCalledWith("quick-capture");
  unlisten();
  expect(remove).toHaveBeenCalledOnce();
});
