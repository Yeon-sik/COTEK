import type { OwnedDeadlineNotification } from "@personal-os/domain/deadlines";

export interface PendingDeadlineNotification { id: number; title?: string; body?: string }
export interface DeadlineTransport {
  supported: boolean;
  maxPending?: number;
  permission(): Promise<boolean>;
  exactPermission(): Promise<boolean>;
  requestPermission(): Promise<boolean>;
  openExactSettings(): Promise<void>;
  pending(): Promise<PendingDeadlineNotification[]>;
  cancel(ids: number[]): Promise<void>;
  schedule(notification: OwnedDeadlineNotification): Promise<void>;
}
