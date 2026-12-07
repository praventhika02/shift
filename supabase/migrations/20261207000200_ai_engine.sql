begin;

alter table public.job_analyses add column ai_trace jsonb not null default '[]';
alter table public.coursework
  add column content_hash text check (content_hash ~ '^[0-9a-f]{64}$'),
  add column extraction jsonb check (jsonb_typeof(extraction) = 'object'),
  add column extraction_status text check (extraction_status = 'processed'),
  add column ai_trace jsonb not null default '[]',
  add constraint coursework_owner_hash unique (user_id, content_hash);
alter table public.challenges add column brief jsonb check (jsonb_typeof(brief) = 'object');
alter table public.initial_reasoning add column submission jsonb;

revoke select on public.job_analyses, public.coursework from authenticated;
grant select (id, user_id, posting_text, analysis, created_at)
  on public.job_analyses to authenticated;
grant select (id, user_id, title, object_path, media_type, size_bytes, extracted_text, created_at,
              content_hash, extraction, extraction_status)
  on public.coursework to authenticated;

create table public.coursework_matches (
  user_id uuid not null,
  job_id uuid not null,
  coursework_id uuid not null,
  candidates jsonb not null check (jsonb_typeof(candidates) = 'object'),
  ai_trace jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, job_id, coursework_id),
  foreign key (user_id, job_id) references public.job_analyses (user_id, id) on delete cascade,
  foreign key (user_id, coursework_id) references public.coursework (user_id, id) on delete cascade
);

create table public.challenge_generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  job_id uuid not null,
  coursework_id uuid not null,
  responsibility_id uuid not null,
  idempotency_key uuid not null,
  classification_override text check (
    classification_override in ('ai_capable', 'ai_assisted', 'human_led', 'uncertain')
  ),
  state text not null check (state in ('generating', 'verified', 'failed')),
  lease uuid not null,
  lease_expires timestamptz not null,
  runs integer not null default 1 check (runs between 1 and 3),
  failure_code text,
  diagnostics jsonb not null default '[]',
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key),
  foreign key (user_id, job_id, coursework_id)
    references public.coursework_matches (user_id, job_id, coursework_id) on delete cascade
);
create index challenge_generations_owner_created on public.challenge_generations (user_id, created_at);

alter table public.coursework_matches enable row level security;
alter table public.challenge_generations enable row level security;
revoke all on public.coursework_matches, public.challenge_generations from public, anon, authenticated;
grant select, insert, update, delete on public.coursework_matches, public.challenge_generations
  to service_role;

create function public.shift_claim_generation(
  p_owner uuid, p_job uuid, p_coursework uuid, p_responsibility uuid, p_key uuid,
  p_override text, p_retry boolean
) returns jsonb language plpgsql set search_path = '' as $$
declare
  g public.challenge_generations%rowtype;
  claimed boolean := false;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text, 0));
  select * into g from public.challenge_generations
    where user_id = p_owner and idempotency_key = p_key for update;
  if found then
    if (g.job_id, g.coursework_id, g.responsibility_id, g.classification_override)
       is distinct from (p_job, p_coursework, p_responsibility, p_override) then
      return jsonb_build_object('conflict', true);
    end if;
    if (g.state = 'failed' and p_retry or
        g.state = 'generating' and g.lease_expires <= now()) and g.runs < 3 then
      update public.challenge_generations set state = 'generating', lease = gen_random_uuid(),
        lease_expires = now() + interval '15 minutes', runs = runs + 1, failure_code = null
        where id = g.id and user_id = p_owner returning * into g;
      claimed := true;
    elsif g.state = 'generating' and g.lease_expires <= now() then
      update public.challenge_generations set state = 'failed', failure_code = 'generation_interrupted'
        where id = g.id and user_id = p_owner returning * into g;
    end if;
  else
    if (select count(*) from public.challenge_generations
      where user_id = p_owner and created_at > now() - interval '1 day') >= 20 then
      return jsonb_build_object('quota', true);
    end if;
    insert into public.challenge_generations (
      user_id, job_id, coursework_id, responsibility_id, idempotency_key,
      classification_override, state, lease, lease_expires
    ) values (
      p_owner, p_job, p_coursework, p_responsibility, p_key,
      p_override, 'generating', gen_random_uuid(), now() + interval '15 minutes'
    ) returning * into g;
    claimed := true;
  end if;
  return jsonb_build_object('id', g.id, 'state', g.state, 'lease', g.lease,
                            'failure_code', g.failure_code, 'claimed', claimed);
end;
$$;

create function public.shift_finish_generation(
  p_owner uuid, p_id uuid, p_lease uuid, p_brief jsonb, p_draft jsonb,
  p_key jsonb, p_trace jsonb, p_failure text
) returns boolean language plpgsql set search_path = '' as $$
declare
  g public.challenge_generations%rowtype;
begin
  select * into g from public.challenge_generations
    where id = p_id and user_id = p_owner and lease = p_lease
      and state = 'generating' and lease_expires > now() for update;
  if not found then return false; end if;
  if p_failure is null then
    if jsonb_typeof(p_brief) is distinct from 'object' or
       jsonb_typeof(p_draft) is distinct from 'array' or
       jsonb_typeof(p_key) is distinct from 'object' then
      raise exception 'Invalid challenge publication';
    end if;
    if jsonb_array_length(p_draft) not between 5 and 12 or
       jsonb_typeof(p_key->'errors') is distinct from 'array' or
       jsonb_typeof(p_key->'grounded_draft') is distinct from 'array' or
       jsonb_typeof(p_key->'verification') is distinct from 'object' then
      raise exception 'Incomplete challenge artifacts';
    end if;
    if jsonb_array_length(p_key->'errors') not between 1 and 4 or
       jsonb_array_length(p_key->'grounded_draft') <> jsonb_array_length(p_draft) or
       (select count(distinct d->>'id') from jsonb_array_elements(p_draft) d)
         <> jsonb_array_length(p_draft) or
       (select count(distinct e->>'statement_id') from jsonb_array_elements(p_key->'errors') e)
         <> jsonb_array_length(p_key->'errors') or
       exists (
         select 1 from jsonb_array_elements(p_draft) d
         where coalesce(d->>'id', '') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
            or coalesce(btrim(d->>'text'), '') = ''
            or not exists (
              select 1 from jsonb_array_elements(p_key->'grounded_draft') clean_statement
              where clean_statement->>'id' = d->>'id'
            )
       ) or exists (
         select 1 from jsonb_array_elements(p_key->'errors') e
         where e->>'verification_status' is distinct from 'model_verified'
           or not exists (
             select 1 from jsonb_array_elements(p_draft) d where d->>'id' = e->>'statement_id'
           )
       ) then
      raise exception 'Invalid challenge identifiers or verification';
    end if;
    insert into public.challenges (
      id, user_id, job_analysis_id, coursework_id, title, supervisor_brief, state, brief
    ) values (
      p_id, p_owner, g.job_id, g.coursework_id, p_brief->>'title',
      p_brief->>'supervisor_brief', 'ready', p_brief
    );
    insert into public.challenge_drafts (user_id, challenge_id, statements)
      values (p_owner, p_id, p_draft);
    insert into public.challenge_keys (user_id, challenge_id, answer_key, verified_at)
      values (p_owner, p_id, p_key, now());
  end if;
  update public.challenge_generations set state =
    case when p_failure is null then 'verified' else 'failed' end,
    diagnostics = diagnostics || p_trace, failure_code = p_failure
    where id = p_id and user_id = p_owner;
  return true;
end;
$$;

create function public.shift_start_attempt(p_owner uuid, p_challenge uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  a public.attempts%rowtype;
begin
  if not exists (select 1 from public.challenges
     where id = p_challenge and user_id = p_owner and state = 'ready') then
    return null;
  end if;
  insert into public.attempts (user_id, challenge_id) values (p_owner, p_challenge)
    on conflict (user_id, challenge_id) do nothing;
  select * into a from public.attempts where user_id = p_owner and challenge_id = p_challenge;
  return jsonb_build_object('id', a.id, 'challenge_id', a.challenge_id, 'state', a.state);
end;
$$;

create function public.shift_submit_reasoning(
  p_owner uuid, p_attempt uuid, p_submission jsonb, p_confidence integer
) returns jsonb language plpgsql set search_path = '' as $$
declare
  a public.attempts%rowtype;
begin
  select * into a from public.attempts where id = p_attempt and user_id = p_owner for update;
  if not found then return null; end if;
  if a.state = 'briefed' then
    if exists (
      select 1 from unnest(array['understanding', 'approach', 'evidence', 'risks']) as fields(name)
      where coalesce(char_length(btrim(p_submission->>name)), 0) not between 1 and 12000
    ) then
      raise exception 'Incomplete initial reasoning';
    end if;
    insert into public.initial_reasoning (user_id, attempt_id, reasoning, confidence, submission)
      values (p_owner, p_attempt, p_submission->>'understanding', p_confidence, p_submission);
    update public.attempts set state = 'reviewing' where id = p_attempt and user_id = p_owner
      returning * into a;
  elsif not exists (select 1 from public.initial_reasoning where user_id = p_owner
      and attempt_id = p_attempt and submission = p_submission and confidence = p_confidence) then
    return jsonb_build_object('conflict', true);
  end if;
  return jsonb_build_object('id', a.id, 'challenge_id', a.challenge_id, 'state', a.state);
end;
$$;

create function public.shift_get_draft(p_owner uuid, p_attempt uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('statements', d.statements)
  from public.attempts a
  join public.initial_reasoning r on r.user_id = a.user_id and r.attempt_id = a.id
  join public.challenge_drafts d on d.user_id = a.user_id and d.challenge_id = a.challenge_id
  join public.challenges c on c.id = a.challenge_id and c.user_id = a.user_id
  where a.id = p_attempt and a.user_id = p_owner and c.state = 'ready'
    and a.state in ('reviewing', 'review_finalised', 'completed');
$$;

revoke execute on function public.shift_claim_generation(uuid, uuid, uuid, uuid, uuid, text, boolean),
  public.shift_finish_generation(uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb, text),
  public.shift_start_attempt(uuid, uuid), public.shift_submit_reasoning(uuid, uuid, jsonb, integer),
  public.shift_get_draft(uuid, uuid) from public, anon, authenticated;
grant execute on function public.shift_claim_generation(uuid, uuid, uuid, uuid, uuid, text, boolean),
  public.shift_finish_generation(uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb, text),
  public.shift_start_attempt(uuid, uuid), public.shift_submit_reasoning(uuid, uuid, jsonb, integer),
  public.shift_get_draft(uuid, uuid) to service_role;

commit;
