begin;

alter table public.attempts
  add column review_submitted_at timestamptz,
  add column handover_submitted_at timestamptz,
  add column assessment_lease uuid,
  add column assessment_lease_expires timestamptz;
alter table public.assessments add column private_trace jsonb not null default '[]';
revoke select on public.attempts, public.assessments from authenticated;
grant select (id,user_id,challenge_id,state,created_at,updated_at,review_submitted_at,handover_submitted_at)
  on public.attempts to authenticated;
grant select (id,user_id,attempt_id,metrics,feedback,created_at)
  on public.assessments to authenticated;

create function public.shift_progress(
  p_owner uuid, p_attempt uuid, p_action text, p_data jsonb
) returns jsonb language plpgsql set search_path = '' as $$
declare
  a public.attempts%rowtype;
  d public.review_decisions%rowtype;
  statement uuid;
  lease uuid;
begin
  select * into a from public.attempts where id=p_attempt and user_id=p_owner for update;
  if not found then return null; end if;

  case p_action
    when 'review_save' then
      if a.state <> 'reviewing' or a.review_submitted_at is not null then
        return jsonb_build_object('error','review_locked');
      end if;
      statement := (p_data->>'statement_id')::uuid;
      if not exists (
        select 1 from public.challenge_drafts cd cross join lateral jsonb_array_elements(cd.statements) s
        where cd.user_id=p_owner and cd.challenge_id=a.challenge_id
          and s->>'id'=statement::text
      ) then return jsonb_build_object('error','unknown_statement'); end if;
      insert into public.review_decisions (user_id,attempt_id,statement_id,action,reasoning,confidence,correction)
        values (p_owner,p_attempt,statement,(p_data->>'action')::public.review_action,
                p_data->>'reasoning',(p_data->>'confidence')::integer,p_data->>'correction')
        on conflict (user_id,attempt_id,statement_id) do update
        set action=excluded.action,reasoning=excluded.reasoning,
            confidence=excluded.confidence,correction=excluded.correction;
    when 'review_submit' then
      if a.review_submitted_at is not null then return jsonb_build_object('ok',true); end if;
      if a.state <> 'reviewing' then return jsonb_build_object('error','stage_locked'); end if;
      if exists (
        select 1 from public.challenge_drafts cd cross join lateral jsonb_array_elements(cd.statements) s
        where cd.user_id=p_owner and cd.challenge_id=a.challenge_id and not exists (
          select 1 from public.review_decisions r where r.user_id=p_owner and r.attempt_id=p_attempt
            and r.statement_id::text=s->>'id'
        )
      ) then return jsonb_build_object('error','review_incomplete'); end if;
      update public.attempts set review_submitted_at=now() where id=p_attempt;
    when 'deliverable_save', 'deliverable_submit' then
      if a.state <> 'reviewing' or a.review_submitted_at is null then
        if p_action='deliverable_submit' and a.state in ('review_finalised','completed')
           and exists (select 1 from public.deliverables where user_id=p_owner
             and attempt_id=p_attempt and content=p_data->>'content') then
          return jsonb_build_object('ok',true);
        end if;
        return jsonb_build_object('error','stage_locked');
      end if;
      insert into public.deliverables (user_id,attempt_id,content)
        values (p_owner,p_attempt,p_data->>'content')
        on conflict (user_id,attempt_id) do update set content=excluded.content;
      if p_action='deliverable_submit' then
        update public.attempts set state='review_finalised' where id=p_attempt;
      end if;
    when 'handover_save', 'handover_submit' then
      if a.state <> 'review_finalised' or a.review_submitted_at is null
        or a.handover_submitted_at is not null then
        if p_action='handover_submit' and a.handover_submitted_at is not null
          and exists (select 1 from public.handovers where user_id=p_owner
            and attempt_id=p_attempt and written_summary=p_data->>'written_summary') then
          return jsonb_build_object('ok',true);
        end if;
        return jsonb_build_object('error','stage_locked');
      end if;
      insert into public.handovers (user_id,attempt_id,written_summary)
        values (p_owner,p_attempt,p_data->>'written_summary')
        on conflict (user_id,attempt_id) do update set written_summary=excluded.written_summary;
      if p_action='handover_submit' then
        update public.attempts set handover_submitted_at=now() where id=p_attempt;
      end if;
    when 'assessment_claim' then
      if a.state='completed' then return jsonb_build_object('status','completed'); end if;
      if a.state <> 'review_finalised' or a.review_submitted_at is null
        or a.handover_submitted_at is null then
        return jsonb_build_object('error','stage_locked');
      end if;
      if a.assessment_lease_expires > now() then return jsonb_build_object('status','running'); end if;
      lease := gen_random_uuid();
      update public.attempts set assessment_lease=lease,
        assessment_lease_expires=now()+interval '4 minutes' where id=p_attempt;
      return jsonb_build_object('status','claimed','lease',lease);
    when 'assessment_finish', 'assessment_release' then
      if a.state <> 'review_finalised' or a.assessment_lease is null
        or a.assessment_lease is distinct from (p_data->>'lease')::uuid
        or a.assessment_lease_expires <= now() then
        return jsonb_build_object('error','assessment_lease_expired');
      end if;
      if p_action='assessment_finish' then
        insert into public.assessments (user_id,attempt_id,metrics,feedback,private_trace)
          values (p_owner,p_attempt,p_data->'metrics',p_data->'feedback',p_data->'trace');
        update public.attempts set state='completed' where id=p_attempt;
      end if;
      update public.attempts set assessment_lease=null,assessment_lease_expires=null where id=p_attempt;
    else
      return jsonb_build_object('error','unknown_action');
  end case;
  -- Bump the activity timestamp even for child-row updates.
  update public.attempts set updated_at=now() where id=p_attempt;
  return jsonb_build_object('ok',true);
end;
$$;
revoke execute on function public.shift_progress(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.shift_progress(uuid,uuid,text,jsonb) to service_role;

create table public.student_workspaces (
  user_id uuid primary key references auth.users on delete cascade,
  cursor_data jsonb not null check (jsonb_typeof(cursor_data)='object')
);
alter table public.student_workspaces enable row level security;
revoke all on public.student_workspaces from public, anon, authenticated;
grant select,insert,update,delete on public.student_workspaces to service_role;

commit;
