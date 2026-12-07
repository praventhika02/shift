import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
const alice = "00000000-0000-4000-8000-000000000001";
const bob = "00000000-0000-4000-8000-000000000002";
const job = "00000000-0000-4000-8000-000000000003";
const coursework = "00000000-0000-4000-8000-000000000004";
const challenge = "00000000-0000-4000-8000-000000000005";
const attempt = "00000000-0000-4000-8000-000000000006";

beforeAll(async () => {
  // Supabase platform schema and JWT identity test fixtures. The migration runs unchanged.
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
    alter table storage.objects enable row level security;
    grant usage on schema auth, storage to authenticated;
    grant select on storage.objects to authenticated;
    create function storage.foldername(text) returns text[] language sql immutable as $$
      select (string_to_array($1, '/'))[1:cardinality(string_to_array($1, '/'))-1]
    $$;
  `);
  const migration = new URL("../../../../supabase/migrations/20261207000100_foundation.sql", import.meta.url);
  await db.exec(await readFile(migration, "utf8"));
  await db.exec(`
    insert into auth.users values ('${alice}'), ('${bob}');
    insert into public.profiles (id, display_name, education_level, academic_discipline, career_interests)
      values ('${alice}', 'Alice', 'University', 'Hospitality', 'Operations'),
             ('${bob}', 'Bob', 'Polytechnic', 'Design', 'Research');
    insert into public.job_analyses (id, user_id, posting_text, analysis)
      values ('${job}', '${alice}', 'Fixture posting', '{}');
    insert into public.coursework (id, user_id, title, object_path, media_type, size_bytes)
      values ('${coursework}', '${alice}', 'Fixture coursework', '${alice}/test.txt', 'text/plain', 10);
    insert into storage.objects values ('coursework', '${alice}/test.txt');
    insert into public.challenges (id, user_id, job_analysis_id, coursework_id, title, supervisor_brief, state)
      values ('${challenge}', '${alice}', '${job}', '${coursework}', 'Fixture', 'Fixture brief', 'ready');
    insert into public.challenge_drafts (user_id, challenge_id, statements)
      values ('${alice}', '${challenge}', '[{"text":"Fixture statement"}]');
    insert into public.challenge_keys (user_id, challenge_id, answer_key, verified_at)
      values ('${alice}', '${challenge}', '{}', now());
    insert into public.attempts (id, user_id, challenge_id)
      values ('${attempt}', '${alice}', '${challenge}');
  `);
}, 30000);

afterAll(async () => { await db.close(); });

async function asMember(userId: string, check: () => Promise<void>) {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${userId}'`);
  try {
    await check();
  } finally {
    await db.exec("reset role; reset request.jwt.claim.sub");
  }
}

describe("embedded PostgreSQL migration", () => {
  it("isolates profile, attempt, and storage records by user", async () => {
    await asMember(bob, async () => {
      expect((await db.query("select display_name from profiles")).rows).toEqual([{ display_name: "Bob" }]);
      expect((await db.query("select id from attempts")).rows).toEqual([]);
      expect((await db.query("select name from storage.objects")).rows).toEqual([]);
    });
    await asMember(alice, async () => {
      expect((await db.query("select name from storage.objects")).rows).toEqual([{ name: `${alice}/test.txt` }]);
      await db.query(`insert into profiles (id, display_name, education_level, academic_discipline, career_interests)
        values ('${alice}', 'New name', 'University', 'Hospitality', 'Operations')
        on conflict (id) do update set id=excluded.id, display_name=excluded.display_name`);
      expect((await db.query("select display_name from profiles")).rows).toEqual([{ display_name: "New name" }]);
    });
  });

  it("blocks attempts that reference another owner's challenge", async () => {
    await expect(db.query(`insert into attempts (user_id, challenge_id) values ('${bob}', '${challenge}')`))
      .rejects.toThrow("Attempt must begin with a verified challenge");
  });

  it("keeps the draft gated and never grants direct access to keys or assessment writes", async () => {
    await asMember(alice, async () => {
      expect((await db.query("select statements from challenge_drafts")).rows).toEqual([]);
      await expect(db.query("select answer_key from challenge_keys")).rejects.toThrow("permission denied");
      await expect(db.query("update attempts set state = 'reviewing'")).rejects.toThrow("permission denied");
      await expect(db.query("update assessments set feedback = '{}'")).rejects.toThrow("permission denied");
    });
    await expect(db.query("update attempts set state = 'reviewing'"))
      .rejects.toThrow("Invalid attempt lifecycle transition");
    await db.exec(`
      insert into initial_reasoning (user_id, attempt_id, reasoning, confidence)
        values ('${alice}', '${attempt}', 'Independent fixture reasoning', 50);
      update attempts set state = 'reviewing';
    `);
    await asMember(alice, async () => {
      expect((await db.query("select statements from challenge_drafts")).rows).toHaveLength(1);
      await expect(db.query("select answer_key from challenge_keys")).rejects.toThrow("permission denied");
    });
    await expect(db.query("update attempts set state = 'completed'"))
      .rejects.toThrow("Invalid attempt lifecycle transition");
  });
});
