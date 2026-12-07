import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = new PGlite();
const owner = "00000000-0000-4000-8000-000000000001";
const stranger = "00000000-0000-4000-8000-000000000002";
const job = "00000000-0000-4000-8000-000000000003";
const course = "00000000-0000-4000-8000-000000000004";
const responsibility = "00000000-0000-4000-8000-000000000005";
const key = "00000000-0000-4000-8000-000000000006";
const claimSql = "select shift_claim_generation($1,$2,$3,$4,$5,null,$6) as value";
const finishSql = "select shift_finish_generation($1,$2,$3,$4,$5,$6,$7,$8) as value";

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema storage;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table storage.buckets (
      id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (bucket_id text references storage.buckets, name text);
    create function storage.foldername(text) returns text[] language sql immutable as $$
      select (string_to_array($1, '/'))[1:cardinality(string_to_array($1, '/'))-1]
    $$;
  `);
  for (const name of ["20261207000100_foundation", "20261207000200_ai_engine"]) {
    await db.exec(await readFile(new URL(`../../../../supabase/migrations/${name}.sql`, import.meta.url), "utf8"));
  }
  await db.exec(`
    insert into auth.users values ('${owner}'), ('${stranger}');
    insert into public.job_analyses (id,user_id,posting_text,analysis) values ('${job}','${owner}','Fixture posting','{}');
    insert into public.coursework (id,user_id,title,object_path,media_type,size_bytes)
      values ('${course}','${owner}','Fixture work','${owner}/work.txt','text/plain',100);
    insert into public.coursework_matches (user_id,job_id,coursework_id,candidates,ai_trace)
      values ('${owner}','${job}','${course}','{}','[]');
  `);
}, 30000);
afterAll(async () => { await db.close(); });

async function scalar<T>(sql: string, args: unknown[]) {
  return (await db.query<{ value: T }>(sql, args)).rows[0].value;
}

it("persists an idempotent publication and releases only the owned draft after reasoning", async () => {
  const args = [owner, job, course, responsibility, key, false];
  const claim = await scalar<{ id: string; lease: string; claimed: boolean; state: string }>(claimSql, args);
  expect(claim).toMatchObject({ state: "generating", claimed: true });
  expect(await scalar(claimSql, args)).toMatchObject({ id: claim.id, claimed: false });
  expect(await scalar(claimSql, [owner, job, course, stranger, key, false])).toEqual({ conflict: true });
  expect(await scalar(finishSql, [stranger, claim.id, claim.lease, null, null, null, "[]", "failure"])).toBe(false);

  const brief = { title: "Fixture scenario", supervisor_brief: "Write a test brief." };
  const draft = Array.from({ length: 5 }, (_, index) => ({
    id: `00000000-0000-4000-8000-00000000001${index}`, text: `Fixture statement ${index}`,
  }));
  const answerKey = { grounded_draft: draft, verification: {},
    errors: [{ statement_id: draft[0].id, verification_status: "model_verified" }] };
  await expect(scalar(finishSql, [owner, claim.id, claim.lease, JSON.stringify(brief),
    "{}", "{}", "[]", null])).rejects.toThrow("Invalid challenge publication");
  expect(await scalar(finishSql, [owner, claim.id, claim.lease, JSON.stringify(brief),
    JSON.stringify(draft), JSON.stringify(answerKey), "[]", null])).toBe(true);
  expect(await scalar(claimSql, args)).toMatchObject({ id: claim.id, state: "verified", claimed: false });

  const attempt = await scalar<{ id: string; state: string }>("select shift_start_attempt($1,$2) as value", [owner, claim.id]);
  expect(attempt.state).toBe("briefed");
  expect(await scalar("select shift_start_attempt($1,$2) as value", [stranger, claim.id])).toBeNull();
  expect(await scalar("select shift_get_draft($1,$2) as value", [owner, attempt.id])).toBeNull();
  const reasoning = JSON.stringify({ understanding: "Fixture reasoning", approach: "Compare", evidence: "Text", risks: "Bias" });
  const submit = "select shift_submit_reasoning($1,$2,$3,$4) as value";
  expect(await scalar(submit, [stranger, attempt.id, reasoning, 75])).toBeNull();
  expect(await scalar(submit, [owner, attempt.id, reasoning, 75])).toMatchObject({ state: "reviewing" });
  expect(await scalar(submit, [owner, attempt.id, reasoning, 75])).toMatchObject({ state: "reviewing" });
  expect(await scalar(submit, [owner, attempt.id, reasoning, 90])).toEqual({ conflict: true });
  expect(await scalar("select shift_get_draft($1,$2) as value", [owner, attempt.id])).toEqual({ statements: draft });
  expect(await scalar("select shift_get_draft($1,$2) as value", [stranger, attempt.id])).toBeNull();
  await db.exec("set role authenticated");
  try {
    await expect(db.query("select * from challenge_keys")).rejects.toThrow("permission denied");
    await expect(scalar("select shift_get_draft($1,$2) as value", [owner, attempt.id])).rejects.toThrow("permission denied");
  } finally {
    await db.exec("reset role");
  }
});

it("recovers expired leases and rejects stale publication", async () => {
  const retryKey = "00000000-0000-4000-8000-000000000007";
  const args = [owner, job, course, responsibility, retryKey, false];
  const first = await scalar<{ id: string; lease: string }>(claimSql, args);
  await db.query("update challenge_generations set lease_expires=now()-interval '1 minute' where id=$1", [first.id]);
  const next = await scalar<{ id: string; lease: string }>(claimSql, args);
  expect(next.id).toBe(first.id);
  expect(next.lease).not.toBe(first.lease);
  expect(await scalar(finishSql, [owner, first.id, first.lease, null, null, null, "[]", "failure"])).toBe(false);
  expect(await scalar(finishSql, [owner, next.id, next.lease, null, null, null, "[]", "fixture_failure"])).toBe(true);
  expect(await scalar(claimSql, args)).toMatchObject({ id: first.id, state: "failed", claimed: false });
});
