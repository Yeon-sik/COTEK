import type { Project } from "../../../types";
import { isGitHubCommitSha } from "@personal-os/domain/project-github";

export interface GitHubConnectionStatus {
  configured: boolean;
  connected: boolean;
  accountLogin: string | null;
  accountName: string | null;
  managementUrl: string | null;
  error: string | null;
}

export type GitHubConfigSource = "local-settings" | "env" | "file" | "none";

export interface GitHubConfigStatus {
  clientId: string;
  configured: boolean;
  appSlug: string | null;
  source: GitHubConfigSource;
}

export interface GitHubConfigInput {
  clientId: string;
  appSlug: string | null;
}

export interface GitHubConfigService {
  getConfigStatus(): Promise<GitHubConfigStatus>;
  saveConfig(input: GitHubConfigInput): Promise<GitHubConfigStatus>;
  deleteConfig(): Promise<GitHubConfigStatus>;
}

export interface GitHubDeviceFlowStart {
  userCode: string;
  verificationUri: string;
  expiresInSeconds: number;
  intervalSeconds: number;
}

export type GitHubDeviceFlowStatus = "pending" | "authorized" | "denied" | "expired";

export interface GitHubDeviceFlowPollResult {
  status: GitHubDeviceFlowStatus;
  retryAfterSeconds: number | null;
  connection: GitHubConnectionStatus | null;
}

export interface GitHubRepositoryOption {
  id: string;
  owner: string;
  name: string;
  fullName: string;
  htmlUrl: string;
  defaultBranch: string;
  private: boolean;
  description: string | null;
}

export type GitHubRepositoryListState =
  | "ready"
  | "no-installations"
  | "no-repositories"
  | "no-search-results"
  | "api-error";

export interface GitHubRepositoryApiError {
  code: string;
  message: string;
  status: number | null;
}

export interface GitHubInstallationRepositoryDiagnostic {
  appSlug: string | null;
  statuses: number[];
  repositoryCount: number;
}

export interface GitHubRepositoryListDiagnostic {
  state: GitHubRepositoryListState;
  userStatus: number | null;
  userCount: number;
  installationStatuses: number[];
  installationCount: number;
  installationRepositories: GitHubInstallationRepositoryDiagnostic[];
  accessibleRepositoryCount: number;
  matchingRepositoryCount: number;
  installedAppSlugs: string[];
  error: GitHubRepositoryApiError | null;
}

export interface GitHubRepositoryListResult {
  repositories: GitHubRepositoryOption[];
  diagnostic: GitHubRepositoryListDiagnostic;
}

export interface GitHubRepositoryLoadState {
  loading: boolean;
  diagnostic: GitHubRepositoryListDiagnostic | null;
  error: string | null;
}

export interface GitHubBranchOption {
  name: string;
  protected: boolean;
}

export interface GitHubRemoteCommit {
  sha: string;
  message: string;
  committedAt: string | null;
  htmlUrl: string;
  author: string | null;
}

export interface GitHubCommitHistoryPage {
  commits: GitHubRemoteCommit[];
  page: number;
  perPage: number;
  hasNextPage: boolean;
}

export interface GitHubCommitHistoryState {
  commits: GitHubRemoteCommit[];
  page: number;
  perPage: number;
  hasNextPage: boolean;
  loading: boolean;
  error: string | null;
}

export interface GitHubRemotePullRequest {
  number: number;
  title: string;
  htmlUrl: string;
  state: string;
  updatedAt: string | null;
  draft: boolean;
  headBranch: string | null;
  baseBranch: string | null;
}

export interface GitHubRepositoryReadModel {
  repository: GitHubRepositoryOption;
  trackedBranch: string;
  remoteHead: GitHubRemoteCommit | null;
  recentCommits: GitHubRemoteCommit[];
  openPullRequests: GitHubRemotePullRequest[];
  queriedAt: string;
}

export type GitHubRemoteVerificationState =
  | "verified-latest"
  | "changed-since-verification"
  | "no-verification"
  | "remote-error";

export interface GitHubProjectReadState {
  model: GitHubRepositoryReadModel | null;
  error: string | null;
  loading: boolean;
  commitHistory: GitHubCommitHistoryState;
}

export interface GitHubIntegrationService {
  getStatus(): Promise<GitHubConnectionStatus>;
  startDeviceFlow(): Promise<GitHubDeviceFlowStart>;
  pollDeviceFlow(): Promise<GitHubDeviceFlowPollResult>;
  cancelDeviceFlow(): Promise<void>;
  disconnect(): Promise<GitHubConnectionStatus>;
  listRepositories(search?: string): Promise<GitHubRepositoryListResult>;
  listBranches(owner: string, repository: string): Promise<GitHubBranchOption[]>;
  readRepository(
    owner: string,
    repository: string,
    branch: string,
  ): Promise<GitHubRepositoryReadModel>;
  readCommitHistory(
    owner: string,
    repository: string,
    branch: string,
    page: number,
  ): Promise<GitHubCommitHistoryPage>;
}

export interface GitHubIntegrationController {
  status: GitHubConnectionStatus;
  deviceFlow: GitHubDeviceFlowStart | null;
  repositories: GitHubRepositoryOption[];
  repositoryLoadState: GitHubRepositoryLoadState;
  branches: GitHubBranchOption[];
  readStates: Readonly<Record<string, GitHubProjectReadState>>;
  statusCheckError: string | null;
  error: string | null;
  busy: boolean;
  refreshStatus: () => Promise<void>;
  connect: () => Promise<void>;
  pollDeviceFlow: () => Promise<void>;
  cancelDeviceFlow: () => Promise<void>;
  disconnect: () => Promise<void>;
  loadRepositories: (search?: string) => Promise<void>;
  loadBranches: (owner: string, repository: string) => Promise<void>;
  refreshProject: (project: Pick<Project, "id" | "githubOwner" | "githubRepo" | "branch">) => Promise<void>;
  loadMoreCommitHistory: (project: Pick<Project, "id" | "githubOwner" | "githubRepo" | "branch">) => Promise<void>;
}

export const disconnectedGitHubStatus: GitHubConnectionStatus = {
  configured: false,
  connected: false,
  accountLogin: null,
  accountName: null,
  managementUrl: null,
  error: null,
};

export const unavailableGitHubIntegration: GitHubIntegrationController = {
  status: disconnectedGitHubStatus,
  deviceFlow: null,
  repositories: [],
  repositoryLoadState: { loading: false, diagnostic: null, error: null },
  branches: [],
  readStates: {},
  statusCheckError: null,
  error: null,
  busy: false,
  refreshStatus: async () => undefined,
  connect: async () => undefined,
  pollDeviceFlow: async () => undefined,
  cancelDeviceFlow: async () => undefined,
  disconnect: async () => undefined,
  loadRepositories: async () => undefined,
  loadBranches: async () => undefined,
  refreshProject: async () => undefined,
  loadMoreCommitHistory: async () => undefined,
};

export function getRemoteVerificationState(
  remoteHeadSha: string | null | undefined,
  lastVerifiedCommit: string | null | undefined,
  remoteError?: string | null,
): GitHubRemoteVerificationState {
  if (remoteError) return "remote-error";
  const verified = lastVerifiedCommit?.trim().toLowerCase() ?? "";
  if (!verified || !isGitHubCommitSha(verified)) return "no-verification";
  const remoteHead = remoteHeadSha?.trim().toLowerCase() ?? "";
  if (!remoteHead || !isGitHubCommitSha(remoteHead)) return "remote-error";
  return remoteHead === verified || remoteHead.startsWith(verified)
    ? "verified-latest"
    : "changed-since-verification";
}

export function getGitHubReadStateKey(projectId: string): string {
  return projectId;
}
