import type { BackfillInput, Note } from "./types/entities";
import { createEntityAuditFields } from "@personal-os/domain/backfill";
import { createId } from "@personal-os/domain/id";

function createTimestampForDate(date?: string): string {
  if (!date) {
    return new Date().toISOString();
  }

  const [year, month, day] = date.split("-").map(Number);

  if (!year || !month || !day) {
    return new Date().toISOString();
  }

  const now = new Date();
  return new Date(
    year,
    month - 1,
    day,
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
    now.getMilliseconds(),
  ).toISOString();
}

export function createNote(
  deviceId: string,
  changes: Pick<Partial<Note>, "title" | "content"> = {},
  recordDate?: string,
  backfillInput?: BackfillInput,
): Note {
  const createdAt = new Date().toISOString();
  const auditFields = createEntityAuditFields(backfillInput, createdAt);

  return {
    ...auditFields,
    id: createId(),
    title: changes.title ?? "새 메모",
    content: changes.content ?? "",
    updatedAt: createTimestampForDate(recordDate),
    deletedAt: null,
    deviceId,
  };
}

export function updateNote(
  note: Note,
  changes: Pick<Partial<Note>, "title" | "content">,
  deviceId: string,
  recordDate?: string,
): Note {
  return {
    ...note,
    ...changes,
    updatedAt: createTimestampForDate(recordDate),
    deviceId,
  };
}

export function softDeleteNote(note: Note, deviceId: string): Note {
  const now = new Date().toISOString();

  return {
    ...note,
    updatedAt: now,
    deletedAt: now,
    deviceId,
  };
}

export function getVisibleNotes(notes: Note[]): Note[] {
  return notes
    .filter((note) => note.deletedAt === null)
    .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
}
