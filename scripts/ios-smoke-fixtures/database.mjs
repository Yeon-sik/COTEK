import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

export const owner = "44fe0548-d1fb-49c5-b727-ee29a310d7b7";
export const peerId = "0c8c1887-d70e-41ff-9803-0f1101bc0bfe";
export const peerNoteId = "75ed90e9-e777-47a5-b784-c0d6d4e3acc9";
const tables = [
  "notes", "tasks", "projects", "project_milestones", "project_actions", "project_ideas", "project_history",
  "workstreams", "workstream_projects", "workstream_milestones", "workstream_actions", "workstream_action_projects",
  "workstream_action_dependencies", "knowledge_documents", "fitness_summary_projections_v2", "workout_records",
  "weight_records", "meal_records", "fitness_nutrition_summary_v1", "finance_summary_daily", "devices",
];
export const knownTables = new Set(tables);

export async function openFixtureDatabase() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid stable language sql as
      $$ select nullif(current_setting('test.user_id', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon;`);
  // The HTTP fixture implements only the queries used by this app. Revision allocation,
  // database triggers, Last Write Wins and account checks run inside PostgreSQL.
  for (const table of tables) {
    await db.exec(`create table ${table} (
      id text primary key, user_id text not null, updated_at timestamptz not null default now(),
      deleted_at timestamptz, source_app text, scope text, date date, document jsonb not null
    );
    alter table ${table} enable row level security;
    create policy owned_rows on ${table} to authenticated
      using (user_id=auth.uid()::text) with check (user_id=auth.uid()::text);
    grant select, insert, update on ${table} to authenticated;`);
  }
  const migrations = new URL("../../supabase/migrations/", import.meta.url);
  const original = await readFile(new URL("20260910130049_dev_control_v1.sql", migrations), "utf8");
  const lww = original.match(/create or replace function public\.prevent_stale_sync_write\(\)[\s\S]*?\$\$;/)?.[0];
  if (!lww) throw Error("Cannot locate the product LWW guard");
  await db.exec(lww);
  await db.exec("create trigger notes_lww before insert or update on notes for each row execute function public.prevent_stale_sync_write()");
  await db.exec(await readFile(new URL("20261005090000_personal_os_incremental_sync.sql", migrations), "utf8"));
  await db.query("select set_config('test.user_id', $1, false)", [owner]);
  await db.exec("set role authenticated");

  async function write(table, row, tx = db) {
    if (!knownTables.has(table) || !(row.id && row.user_id === owner)) throw Error("Unexpected fixture row");
    await tx.query(`insert into ${table} (id,user_id,updated_at,deleted_at,date,source_app,scope,document)
      values ($1,$2,coalesce($3::timestamptz,now()),$4,$5,$6,$7,$8)
      on conflict (id) do update set updated_at=excluded.updated_at, deleted_at=excluded.deleted_at,
      date=excluded.date, source_app=excluded.source_app, scope=excluded.scope, document=excluded.document`,
    [row.id, owner, row.updated_at ?? null, row.deleted_at ?? null, row.date ?? null,
      row.source_app ?? null, row.scope ?? null, JSON.stringify(row)]);
  }
  async function read(table, query) {
    if (!knownTables.has(table)) throw Error("Unknown fixture table");
    const ids = query.get("id");
    const dates = query.getAll("date");
    const since = query.get("last_seen_at");
    // All values are bound parameters. Unsupported requests fail instead of returning invented success.
    if (query.get("user_id") !== "eq." + owner) throw Error("Missing account filter on " + table);
    if (ids && !/^in\.\([^()]+\)$/.test(ids)) throw Error("Unsupported ID filter");
    const selected = ids ? ids.slice(4, -1).split(",") : null;
    const result = await db.query(`select document from ${table} where user_id=$1
      and ($2::text[] is null or id=any($2)) order by id limit $3 offset $4`,
    [owner, selected, Number(query.get("limit") ?? 1000), Number(query.get("offset") ?? 0)]);
    return result.rows.map(r => r.document).filter(row =>
      (!since || row.last_seen_at >= since.slice(4))
      && dates.every(filter => filter.startsWith("gte.") ? row.date >= filter.slice(4)
        : filter.startsWith("lte.") ? row.date <= filter.slice(4) : filter === "eq." + row.date));
  }
  async function rpc(name, data) {
    if (name === "get_personal_os_sync_cursor_v1") {
      return (await db.query("select public.get_personal_os_sync_cursor_v1() v")).rows[0].v;
    }
    if (name === "read_personal_os_sync_changes_v1") {
      return (await db.query("select public.read_personal_os_sync_changes_v1($1,$2,$3,$4) v",
        [data.p_epoch, data.p_after_revision, data.p_until_revision, data.p_limit])).rows[0].v;
    }
    throw Error("Unexpected RPC " + name);
  }
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await write("weight_records", { id: "76a17aea-8e72-4230-895d-1a8135a009fe", user_id: owner,
    date: yesterday, weight_kg: 71.8, source_app: "fitness", scope: "both", contract_version: 1,
    metadata: {}, device_id: peerId, updated_at: new Date().toISOString(), deleted_at: null });
  // Cover month boundaries between the runner timezone and the simulator timezone.
  const now = new Date();
  for (const offset of [-1,0,1]) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth()+offset, 1)).toISOString().slice(0,10);
    await write("finance_summary_daily", { id: date, user_id: owner, date,
      income_krw: 77777, expense_krw: 170, net_krw: 77607, entry_count: 9 });
  }
  return { db, write, read, rpc };
}
