begin;

create type public.challenge_state as enum ('pending_verification', 'ready', 'rejected');
create type public.attempt_state as enum ('briefed', 'reviewing', 'review_finalised', 'completed');
create type public.review_action as enum ('accept', 'modify', 'reject');

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 100),
  education_level text not null check (char_length(btrim(education_level)) between 1 and 100),
  academic_discipline text not null check (char_length(btrim(academic_discipline)) between 1 and 120),
  career_interests text not null check (char_length(btrim(career_interests)) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.job_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  posting_text text not null check (char_length(posting_text) between 1 and 50000),
  analysis jsonb not null check (jsonb_typeof(analysis) = 'object'),
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

create table public.coursework (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  title text not null check (char_length(title) between 1 and 250),
  object_path text not null unique check (
    object_path like user_id::text || '/%' and char_length(object_path) <= 512
  ),
  media_type text not null check (media_type in (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain'
  )),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  extracted_text text check (char_length(extracted_text) <= 1000000),
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  job_analysis_id uuid not null,
  coursework_id uuid not null,
  title text not null check (char_length(title) between 1 and 250),
  supervisor_brief text not null check (char_length(supervisor_brief) between 1 and 12000),
  state public.challenge_state not null default 'pending_verification',
  created_at timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, job_analysis_id) references public.job_analyses(user_id, id),
  foreign key (user_id, coursework_id) references public.coursework(user_id, id)
);

create table public.challenge_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  challenge_id uuid not null,
  statements jsonb not null check (jsonb_typeof(statements) = 'array'),
  created_at timestamptz not null default now(),
  unique (user_id, challenge_id),
  foreign key (user_id, challenge_id) references public.challenges(user_id, id) on delete cascade
);

create table public.challenge_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  challenge_id uuid not null,
  answer_key jsonb not null check (jsonb_typeof(answer_key) = 'object'),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, challenge_id),
  foreign key (user_id, challenge_id) references public.challenges(user_id, id) on delete cascade
);

create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  challenge_id uuid not null,
  state public.attempt_state not null default 'briefed',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, challenge_id),
  foreign key (user_id, challenge_id) references public.challenges(user_id, id) on delete cascade
);

create table public.initial_reasoning (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  attempt_id uuid not null,
  reasoning text not null check (char_length(btrim(reasoning)) between 1 and 12000),
  confidence integer not null check (confidence between 0 and 100),
  created_at timestamptz not null default now(),
  unique (user_id, attempt_id),
  foreign key (user_id, attempt_id) references public.attempts(user_id, id) on delete cascade
);

create table public.review_decisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  attempt_id uuid not null,
  statement_id uuid not null,
  action public.review_action not null,
  reasoning text not null check (char_length(btrim(reasoning)) between 1 and 12000),
  confidence integer not null check (confidence between 0 and 100),
  correction text check (char_length(btrim(correction)) between 1 and 12000),
  created_at timestamptz not null default now(),
  check ((action = 'modify') = (correction is not null)),
  unique (user_id, attempt_id, statement_id),
  foreign key (user_id, attempt_id) references public.attempts(user_id, id) on delete cascade
);

create table public.deliverables (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  attempt_id uuid not null,
  content text not null check (char_length(btrim(content)) between 1 and 40000),
  created_at timestamptz not null default now(),
  unique (user_id, attempt_id),
  foreign key (user_id, attempt_id) references public.attempts(user_id, id) on delete cascade
);

create table public.handovers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  attempt_id uuid not null,
  written_summary text not null check (char_length(btrim(written_summary)) between 1 and 20000),
  transcript text check (char_length(transcript) <= 40000),
  created_at timestamptz not null default now(),
  unique (user_id, attempt_id),
  foreign key (user_id, attempt_id) references public.attempts(user_id, id) on delete cascade
);

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  attempt_id uuid not null,
  metrics jsonb not null check (jsonb_typeof(metrics) = 'object'),
  feedback jsonb not null check (jsonb_typeof(feedback) = 'object'),
  created_at timestamptz not null default now(),
  unique (user_id, attempt_id),
  foreign key (user_id, attempt_id) references public.attempts(user_id, id) on delete cascade
);

create index attempts_owner_recent_idx on public.attempts (user_id, created_at desc);
create index challenges_job_idx on public.challenges (user_id, job_analysis_id);
create index challenges_coursework_idx on public.challenges (user_id, coursework_id);

create function public.shift_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_updated before update on public.profiles
for each row execute function public.shift_touch_updated_at();
create trigger attempts_updated before update on public.attempts
for each row execute function public.shift_touch_updated_at();

create function public.shift_validate_attempt() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.state <> 'briefed' or not exists (
      select 1 from public.challenges c join public.challenge_keys k
        on k.user_id = c.user_id and k.challenge_id = c.id
      join public.challenge_drafts d on d.user_id = c.user_id and d.challenge_id = c.id
      where c.user_id = new.user_id and c.id = new.challenge_id
        and c.state = 'ready' and k.verified_at is not null
    ) then
      raise exception 'Attempt must begin with a verified challenge';
    end if;
    return new;
  end if;

  if (new.id, new.user_id, new.challenge_id) is distinct from
     (old.id, old.user_id, old.challenge_id) then
    raise exception 'Attempt identity is immutable';
  end if;
  if new.state = old.state then
    return new;
  end if;
  if old.state = 'briefed' and new.state = 'reviewing' and exists (
    select 1 from public.initial_reasoning r where r.attempt_id = new.id and r.user_id = new.user_id
  ) then
    return new;
  end if;
  if old.state = 'reviewing' and new.state = 'review_finalised' and exists (
    select 1 from public.deliverables d where d.attempt_id = new.id and d.user_id = new.user_id
  ) then
    return new;
  end if;
  if old.state = 'review_finalised' and new.state = 'completed' and exists (
    select 1 from public.handovers h where h.attempt_id = new.id and h.user_id = new.user_id
  ) and exists (
    select 1 from public.assessments a where a.attempt_id = new.id and a.user_id = new.user_id
  ) then
    return new;
  end if;
  raise exception 'Invalid attempt lifecycle transition';
end;
$$;

create trigger attempts_lifecycle before insert or update on public.attempts
for each row execute function public.shift_validate_attempt();

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant insert (id, display_name, education_level, academic_discipline, career_interests),
  update (id, display_name, education_level, academic_discipline, career_interests)
  on public.profiles to authenticated;
create policy profile_read on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy profile_insert on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy profile_update on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

alter table public.job_analyses enable row level security;
revoke all on public.job_analyses from public, anon, authenticated;
grant select, insert, update, delete on public.job_analyses to service_role;
grant select on public.job_analyses to authenticated;
create policy owner_read on public.job_analyses for select to authenticated using ((select auth.uid()) = user_id);

alter table public.coursework enable row level security;
revoke all on public.coursework from public, anon, authenticated;
grant select, insert, update, delete on public.coursework to service_role;
grant select on public.coursework to authenticated;
create policy owner_read on public.coursework for select to authenticated using ((select auth.uid()) = user_id);

alter table public.challenges enable row level security;
revoke all on public.challenges from public, anon, authenticated;
grant select, insert, update, delete on public.challenges to service_role;
grant select on public.challenges to authenticated;
create policy owner_read on public.challenges for select to authenticated using ((select auth.uid()) = user_id);

alter table public.challenge_drafts enable row level security;
revoke all on public.challenge_drafts from public, anon, authenticated;
grant select, insert, update, delete on public.challenge_drafts to service_role;

alter table public.attempts enable row level security;
revoke all on public.attempts from public, anon, authenticated;
grant select, insert, update, delete on public.attempts to service_role;
grant select on public.attempts to authenticated;
create policy owner_read on public.attempts for select to authenticated using ((select auth.uid()) = user_id);

alter table public.initial_reasoning enable row level security;
revoke all on public.initial_reasoning from public, anon, authenticated;
grant select, insert, update, delete on public.initial_reasoning to service_role;
grant select on public.initial_reasoning to authenticated;
create policy owner_read on public.initial_reasoning for select to authenticated using ((select auth.uid()) = user_id);

alter table public.review_decisions enable row level security;
revoke all on public.review_decisions from public, anon, authenticated;
grant select, insert, update, delete on public.review_decisions to service_role;
grant select on public.review_decisions to authenticated;
create policy owner_read on public.review_decisions for select to authenticated using ((select auth.uid()) = user_id);

alter table public.deliverables enable row level security;
revoke all on public.deliverables from public, anon, authenticated;
grant select, insert, update, delete on public.deliverables to service_role;
grant select on public.deliverables to authenticated;
create policy owner_read on public.deliverables for select to authenticated using ((select auth.uid()) = user_id);

alter table public.handovers enable row level security;
revoke all on public.handovers from public, anon, authenticated;
grant select, insert, update, delete on public.handovers to service_role;
grant select on public.handovers to authenticated;
create policy owner_read on public.handovers for select to authenticated using ((select auth.uid()) = user_id);

alter table public.assessments enable row level security;
revoke all on public.assessments from public, anon, authenticated;
grant select, insert, update, delete on public.assessments to service_role;

alter table public.challenge_keys enable row level security;
revoke all on public.challenge_keys from public, anon, authenticated;
grant select, insert, update, delete on public.challenge_keys to service_role;

grant select on public.challenge_drafts, public.assessments to authenticated;
create policy draft_after_reasoning on public.challenge_drafts for select to authenticated using (
  (select auth.uid()) = user_id and exists (
    select 1
      from public.attempts a
      join public.initial_reasoning r on r.user_id = a.user_id and r.attempt_id = a.id
      join public.challenges c on c.user_id = a.user_id and c.id = a.challenge_id
      where a.user_id = challenge_drafts.user_id and a.challenge_id = challenge_drafts.challenge_id
        and a.state in ('reviewing', 'review_finalised', 'completed') and c.state = 'ready'
  )
);

create policy assessment_after_completion on public.assessments for select to authenticated using (
  (select auth.uid()) = user_id and exists (
    select 1 from public.attempts a where a.user_id = assessments.user_id
      and a.id = assessments.attempt_id and a.state = 'completed'
  )
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'coursework', 'coursework', false, 10485760,
  array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain']
);

-- Upload and deletion are reserved for the server's future validated ingestion route.
create policy coursework_owner_download on storage.objects for select to authenticated using (
  bucket_id = 'coursework' and (storage.foldername(name))[1] = (select auth.uid())::text
);

commit;
