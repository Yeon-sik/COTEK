import type {
  Device,
  FitnessSummaryProjectionV2,
  KnowledgeDocument,
  LegacyWorkoutRecordV1,
  MealRecord,
  Note,
  Project,
  ProjectAction,
  ProjectHistory,
  ProjectIdea,
  ProjectMilestone,
  Task,
  WeightRecord,
  Workstream,
  WorkstreamAction,
  WorkstreamActionDependency,
  WorkstreamActionProject,
  WorkstreamMilestone,
  WorkstreamProject,
} from "@personal-os/domain/entities";
import type { FitnessNutritionSummaryV1 } from "./fitnessNutrition";
import type { LocalSyncState } from "./sync/syncState";

export interface LocalDataSnapshot {
  /** Rows, dirty revisions and pull cursor are persisted in one local envelope. */
  syncState?: LocalSyncState;
  notes: Note[];
  tasks: Task[];
  /** Frozen v1 source rows retained only as a local compatibility archive. */
  workoutRecords: LegacyWorkoutRecordV1[];
  /** Authenticated Fitness-owned v1 read model, separate from local archives. */
  fitnessSharedWorkoutRecords?: LegacyWorkoutRecordV1[];
  fitnessSummaryProjections: FitnessSummaryProjectionV2[];
  /** Absent in old caches; full owner-view reads replace this collection. */
  fitnessNutritionSummaries?: FitnessNutritionSummaryV1[];
  /** Fresh, read-only compatibility pull; legacy local weights remain in weightRecords. */
  fitnessWeightRecords?: WeightRecord[];
  /** Legacy meal/weight source rows are local archives, not live OS read models. */
  mealRecords: MealRecord[];
  weightRecords: WeightRecord[];
  devices: Device[];
  projects: Project[];
  projectMilestones: ProjectMilestone[];
  projectActions: ProjectAction[];
  projectIdeas: ProjectIdea[];
  projectHistory: ProjectHistory[];
  workstreams: Workstream[];
  workstreamProjects: WorkstreamProject[];
  workstreamMilestones: WorkstreamMilestone[];
  workstreamActions: WorkstreamAction[];
  workstreamActionProjects: WorkstreamActionProject[];
  workstreamActionDependencies: WorkstreamActionDependency[];
  knowledgeDocuments: KnowledgeDocument[];
}
