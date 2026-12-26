import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppNavigation } from "./useAppNavigation";

const storage = new Map<string, string>();
let navigation: ReturnType<typeof useAppNavigation>;
let app: ReactTestRenderer;
function Navigation({ ios }: { ios: boolean }) {
  navigation = useAppNavigation(ios);
  return null;
}
function launch(ios = true) {
  act(() => { app = create(<Navigation ios={ios} />); });
}
function close() {
  act(() => app.unmount());
}
beforeEach(() => {
  storage.clear();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
});
afterEach(() => { close(); vi.unstubAllGlobals(); });

it("reopens the last iPhone tab and records section only while the preference is enabled", () => {
  launch();
  act(() => {
    navigation.setResumeLastScreen(true);
    navigation.setActiveView("records");
    navigation.setRecordSection("memo");
  });
  close();
  launch();
  expect([navigation.activeView, navigation.recordSection]).toEqual(["records", "memo"]);
  act(() => navigation.setResumeLastScreen(false));
  close();
  launch();
  expect([navigation.activeView, navigation.recordSection]).toEqual(["home", "all"]);
});

it("leaves desktop navigation independent of the iPhone setting", () => {
  storage.set("personal-os:ios-resume-screen", '{"tab":"projects","section":"all"}');
  launch(false);
  expect(navigation.activeView).toBe("home");
  expect(storage.size).toBe(1);
});

it.each(["undefined", '{"tab":["settings"],"section":"tasks"}', '{"tab":"constructor","section":"memo"}'])(
  "recovers the home screen with an invalid stored route (%s)", value => {
    storage.set("personal-os:ios-resume-screen", value);
    launch();
    expect(navigation.activeView).toBe("home");
    expect(navigation.resumeLastScreen).toBe(false);
  },
);
