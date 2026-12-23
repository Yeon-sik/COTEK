import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalDataSnapshot, Task } from "../../types";
import type { FitnessNutritionSummaryV1 } from "@personal-os/data/fitness-nutrition";
import type { SyncStatus } from "@personal-os/data/sync";
import { QuickActionOverlay } from "../command-center/quickActions/QuickActionOverlay";
import { RecordCalendar } from "./RecordCalendar";
import { RecordsPanel } from "./RecordsPanel";
import { SelectedDateRecords } from "./components/SelectedDateRecords";
import { RecordsOverview } from "./components/RecordsOverview";

// The overlay's document focus trap is covered by its own tests; here we verify
// that calendar/date actions still open it with the existing write callbacks.
vi.mock("../command-center/quickActions/QuickActionOverlay", () => ({
  QuickActionOverlay: () => null,
}));

const today = "2026-10-02";
const task: Task = {
  id: "task-today",
  text: "프로젝트 계획 확인",
  isDone: true,
  orderIndex: 0,
  dueDate: today,
  dueTime: null,
  plannedDate: today,
  createdAt: "2026-10-02T03:00:00.000Z",
  updatedAt: "2026-10-02T03:00:00.000Z",
  deletedAt: null,
  deviceId: "device-a",
  isBackfilled: false,
  backfilledAt: null,
  backfillReason: null,
};

const snapshot: LocalDataSnapshot = {
  notes: [],
  tasks: [task],
  workoutRecords: [],
  fitnessSummaryProjections: [],
  mealRecords: [],
  weightRecords: [],
  devices: [],
  projects: [],
  projectMilestones: [],
  projectActions: [],
  projectIdeas: [],
  projectHistory: [],
  workstreams: [],
  workstreamProjects: [],
  workstreamMilestones: [],
  workstreamActions: [],
  workstreamActionProjects: [],
  workstreamActionDependencies: [],
  knowledgeDocuments: [],
};

const syncStatus: SyncStatus = {
  mode: "local-only",
  label: "로컬 저장",
  detail: "",
  isOnline: false,
  lastSyncedAt: null,
  isConfigured: false,
};

const fitnessNutritionSummary: FitnessNutritionSummaryV1 = {
  id: today,
  date: today,
  contractVersion: 1,
  mealCount: 2,
  calories: 1200,
  carbsGrams: 100,
  proteinGrams: 80,
  fatGrams: 40,
  updatedAt: "2026-10-02T18:00:00.000Z",
};

const renderers: ReactTestRenderer[] = [];

function renderPanel(selectedDate = today, snapshotOverride: LocalDataSnapshot = snapshot) {
  const callbacks = {
    loadFinanceDailySummaries: vi.fn(async () => []),
    onAddNoteForDate: vi.fn(),
    onAddTask: vi.fn(),
    onDeleteNote: vi.fn(),
    onDeleteTask: vi.fn(),
    onSelectDate: vi.fn(),
    onToggleTask: vi.fn(),
  };
  let renderer!: ReactTestRenderer;
  const target = { focus: vi.fn(), scrollIntoView: vi.fn() };
  act(() => {
    renderer = create(
      <RecordsPanel
        selectedDate={selectedDate}
        snapshot={snapshotOverride}
        syncStatus={syncStatus}
        financeEnabled={false}
        {...callbacks}
      />,
      { createNodeMock: element => element.props["aria-label"] === "선택 날짜 기록" ? target : null },
    );
  });
  renderers.push(renderer);
  return { renderer, callbacks, target };
}

function textContent(instance: ReactTestInstance): string {
  return instance.children
    .map((child) => typeof child === "string" ? child : textContent(child))
    .join("");
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 2, 12));
  vi.stubGlobal("window", {
    confirm: vi.fn(() => true),
    setTimeout,
  });
});

afterEach(() => {
  for (const renderer of renderers.splice(0)) {
    act(() => renderer.unmount());
  }
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("RecordsPanel calendar-first record hub", () => {
  it("moves focus to the selected date without changing the date or opening an editor", () => {
    const { renderer, callbacks, target } = renderPanel();
    const region = renderer.root.findByProps({ "aria-label": "선택 날짜 기록" });
    const jump = renderer.root.findByProps({ "aria-controls": region.props.id });
    expect(textContent(jump)).toBe("기록 보기");
    act(() => jump.props.onClick());
    expect(target.scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    expect(target.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(callbacks.onSelectDate).not.toHaveBeenCalled();
    expect(renderer.root.findAllByType(QuickActionOverlay)).toHaveLength(0);
  });

  it("requires a confirmed deletion from the daily list", async () => {
    const { renderer, callbacks } = renderPanel();
    const remove = renderer.root.findByProps({ "aria-label": "할 일 삭제" });
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await act(async () => { await remove.props.onClick(); });
    expect(callbacks.onDeleteTask).not.toHaveBeenCalled();
    await act(async () => { await remove.props.onClick(); });
    expect(callbacks.onDeleteTask).toHaveBeenCalledWith(task.id);
  });

  it("keeps the existing stacked calendar first, date selection, and task completion", () => {
    const { renderer, callbacks } = renderPanel();
    const section = renderer.root.findByType("section");
    expect(section.findByType(RecordCalendar)).toBeDefined();
    const calendar = renderer.root.findByType(RecordCalendar);
    expect(calendar.props.markerByDate[today].tasks.allPlannedDone).toBe(true);

    act(() => calendar.props.onSelectDate("2026-10-03"));
    expect(callbacks.onSelectDate).toHaveBeenCalledWith("2026-10-03");

    act(() => {
      renderer.root.findByProps({ "aria-label": "할 일 완료 전환" }).props.onChange();
    });
    expect(callbacks.onToggleTask).toHaveBeenCalledWith(task.id);
    expect(callbacks.loadFinanceDailySummaries).not.toHaveBeenCalled();
  });

  it("opens the existing Quick Action with the selected day and write callbacks", () => {
    const { renderer, callbacks } = renderPanel();
    const source = { focus: vi.fn() } as unknown as HTMLElement;
    act(() => {
      renderer.root.findByType(SelectedDateRecords).props.onOpenQuickAction(today, source);
    });
    const overlay = renderer.root.findByType(QuickActionOverlay);
    expect(overlay.props.selectedDate).toBe(today);
    expect(overlay.props.isBackfill).toBe(false);
    expect(overlay.props.onAddNote).toBe(callbacks.onAddNoteForDate);
    expect(overlay.props.onAddTask).toBe(callbacks.onAddTask);

    act(() => overlay.props.onClose());
    expect(renderer.root.findAllByType(QuickActionOverlay)).toHaveLength(0);
    act(() => { vi.runOnlyPendingTimers(); });
    expect(source.focus).toHaveBeenCalledTimes(1);
  });

  it("shows the Fitness daily nutrition summary in selected-date records", () => {
    const { renderer } = renderPanel(today, {
      ...snapshot,
      fitnessNutritionSummaries: [fitnessNutritionSummary],
    });
    expect(renderer.root.findByType(SelectedDateRecords).props.records.fitnessNutritionSummary)
      .toEqual(fitnessNutritionSummary);
    const rendered = textContent(renderer.root.findByType(SelectedDateRecords));

    expect(rendered).toContain("Fitness 식단 2회 요약");
    expect(rendered).toContain("1,200 kcal");
    expect(rendered).toContain("개별 메뉴와 원본 식사 정보는 Fitness App에서 확인하세요.");
  });

  it("waits for native consent and retains the past-date backfill mode", async () => {
    const { renderer } = renderPanel("2026-10-01");
    const source = { focus: vi.fn() } as unknown as HTMLElement;
    const selected = renderer.root.findByType(SelectedDateRecords);
    vi.mocked(window.confirm).mockResolvedValueOnce(false);
    await act(async () => selected.props.onOpenBackfillAction(source));
    expect(renderer.root.findAllByType(QuickActionOverlay)).toHaveLength(0);

    await act(async () => selected.props.onOpenBackfillAction(source));
    expect(window.confirm).toHaveBeenCalledTimes(2);
    expect(renderer.root.findByType(QuickActionOverlay).props.isBackfill).toBe(true);
    expect(renderer.root.findByType(QuickActionOverlay).props.selectedDate).toBe("2026-10-01");
  });

  it("puts collapsed month charts after date records and preserves point details", () => {
    const { renderer } = renderPanel();
    const overview = renderer.root.findByType(RecordsOverview);
    const details = overview.findByType("details");
    expect(details.props.open).toBeUndefined();
    expect(overview.findByType("summary").findAllByType("span")[0].children).toEqual(["월간 흐름"]);
    expect(JSON.stringify(renderer.toJSON())).not.toContain("오늘의 지휘판");

    const section = renderer.root.findByType("section");
    const dateRecords = renderer.root.findByType(SelectedDateRecords);
    expect(section.children.indexOf(overview)).toBeGreaterThan(section.children.indexOf(dateRecords));
    const taskPoint = overview.findAllByType("button").find(
      (button) => String(button.props["aria-label"]).includes("완료 1/1"),
    );
    expect(taskPoint).toBeDefined();
    expect(overview.findAllByType("p").some(
      (paragraph) => paragraph.children.join("").includes(task.text),
    )).toBe(false);
    act(() => taskPoint?.props.onFocus());
    expect(overview.findAllByType("p").some(
      (paragraph) => paragraph.children.join("").includes(task.text),
    )).toBe(true);
  });
});
