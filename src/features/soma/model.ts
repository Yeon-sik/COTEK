export type Kind = "NOTE" | "EVENT" | "TASK";

export interface Profile {
  account: string;
  login: string;
  email?: string | null;
  emailVerified?: boolean;
  nonce: string;
  expires: string;
}

export interface Item {
  id: string;
  kind: Kind;
  title: string;
  content: string;
  day: string | null;
  start: string | null;
  finish: string | null;
  until: string | null;
  done: boolean;
  deleted: boolean;
}
export interface Row extends Item {
  revision: number;
  change: number;
}
export interface Write extends Item {
  request: string;
  base: number;
}
export interface Pending {
  command: Write;
  issue?: "conflict" | "invalid";
}
export interface Workspace {
  format: 1;
  account: string;
  cursor: number;
  rows: Row[];
  pending: Pending[];
}
export interface Checkpoint {
  revision: number;
  snapshot: Workspace;
}
export interface Transport {
  load(): Promise<Checkpoint | null>;
  persist(snapshot: Workspace, expectedRevision: number): Promise<number>;
  push(command: Write): Promise<{ revision: number; change: number }>;
  pull(cursor: number): Promise<{ changes: Row[]; cursor: number; more: boolean }>;
}

export const labels: Record<Kind, string> = { NOTE: "메모", EVENT: "일정", TASK: "할 일" };
export const key = (item: Item) => item.kind + "/" + item.id;
export function newId() {
  // Some older Android WebViews only have getRandomValues on the app origin.
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function blank(kind: Kind, day: string | null = null): Item {
  return { id: newId(), kind, title: "", content: "", day: kind === "NOTE" ? null : day,
    start: null, finish: null, until: null, done: false, deleted: false };
}

// Always project explicitly. Never spread legacy data or server metadata into a command.
export function values(item: Item): Item {
  const { id, kind, title, content, day, start, finish, until, done, deleted } = item;
  return { id, kind, title, content, day, start, finish, until, done, deleted };
}
export function changeDay(item: Item, day: string | null): Partial<Item> {
  const range = item.kind === "EVENT" && day !== null;
  const sameDay = item.day !== null && item.finish === item.day;
  return {
    day,
    start: day ? item.start : null,
    finish: range ? (sameDay ? day : item.finish) : null,
    until: range ? item.until : null,
  };
}

export function validation(item: Item): string | null {
  if (item.deleted) return null;
  if (!item.title.trim() && !(item.kind === "NOTE" && item.content.trim())) {
    return item.kind === "NOTE" ? "제목이나 내용을 입력하세요." : "제목을 입력하세요.";
  }
  if (item.title.length > 512 || new TextEncoder().encode(item.content).length > 65536
    || item.title.includes("\0") || item.content.includes("\0")) {
    return "제목은 512자, 본문은 UTF-8 기준 64KB까지 저장할 수 있습니다. 빈 문자도 확인하세요.";
  }
  if (item.kind !== "EVENT" && (item.finish || item.until)) return "종료일은 일정에만 지정할 수 있습니다.";
  if (item.kind !== "TASK" && item.done) return "할 일만 완료할 수 있습니다.";
  if (item.kind === "NOTE" && (item.day || item.start)) return "메모에는 날짜를 지정할 수 없습니다.";
  if (item.kind === "EVENT" && !item.day) return "일정의 시작일을 선택하세요.";
  if (item.start && !item.day) return "시간에 해당하는 날짜를 선택하세요.";
  if (item.until && !item.finish) return "종료일을 선택하세요.";
  if (item.day && item.finish && (item.finish < item.day ||
    (item.finish === item.day && item.start && item.until && item.until < item.start))) {
    return "종료 시각은 시작 시각 이후로 지정하세요.";
  }
  return null;
}
export function visibleRows(data: Workspace): Row[] {
  const byId = new Map(data.rows.map(row => [key(row), row]));
  for (const { command } of data.pending) {
    byId.set(key(command), { ...values(command), revision: command.base + 1, change: Number.MAX_SAFE_INTEGER });
  }
  return [...byId.values()].filter(row => !row.deleted);
}
