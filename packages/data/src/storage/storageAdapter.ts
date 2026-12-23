import type { LocalDataSnapshot } from "../snapshot";

// 저장소 구현을 교체하기 위한 최소 인터페이스다.
// 현재는 localStorage를 쓰지만 IndexedDB/SQLite 어댑터로 확장할 수 있다.
export interface StorageAdapter {
  load(): Promise<LocalDataSnapshot>;
  save(snapshot: LocalDataSnapshot): Promise<void>;
}

// 첫 실행에서 사용할 빈 스냅샷이다.
export function createEmptySnapshot(): LocalDataSnapshot {
  return {
    notes: [],
    tasks: [],
    workoutRecords: [],
    fitnessSharedWorkoutRecords: [],
    fitnessSummaryProjections: [],
    fitnessNutritionSummaries: [],
    fitnessWeightRecords: [],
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
}
