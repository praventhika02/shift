create table public.peer_portfolio_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  task_id uuid not null references public.peer_tasks on delete cascade,
  digest text not null unique check (char_length(digest)=64),
  snapshot jsonb not null check (jsonb_typeof(snapshot)='array'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '7 days',
  revoked_at timestamptz
);
create index peer_portfolio_links_owner on public.peer_portfolio_links(user_id, task_id);
create table public.peer_interview_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  pitch_id uuid not null references public.peer_pitches on delete cascade,
  answer_digest bytea not null,
  answer text not null check (char_length(answer) between 1 and 8000),
  question text not null,
  feedback jsonb,
  status text not null check (status in ('generating','failed','ready')),
  lease uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id,pitch_id,answer_digest)
);
create index peer_interview_attempts_pitch on public.peer_interview_attempts(user_id,pitch_id,created_at desc);
alter table public.peer_portfolio_links enable row level security;
alter table public.peer_interview_attempts enable row level security;
revoke all on public.peer_portfolio_links,public.peer_interview_attempts from public,anon,authenticated;
grant select,insert,update,delete on public.peer_portfolio_links,public.peer_interview_attempts to service_role;

create function public.shift_peer_portfolio(p_owner uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  task public.peer_tasks%rowtype;
  pitch public.peer_pitches%rowtype;
  link public.peer_portfolio_links%rowtype;
  attempt public.peer_interview_attempts%rowtype;
begin
  if p_action='open' then
    select * into link from peer_portfolio_links
      where digest=p_data->>'digest' and revoked_at is null and expires_at>now();
    if not found then return '{"error":"not_found"}'; end if;
    return jsonb_build_object('sections',link.snapshot);
  elsif p_action='revoke' then
    update peer_portfolio_links set revoked_at=now()
      where user_id=p_owner and id=(p_data->>'id')::uuid and revoked_at is null;
    if not found then return '{"error":"not_found"}'; end if;
    return '{"ok":true}';
  elsif p_action in ('share','links') then
    select * into task from peer_tasks where id=(p_data->>'task_id')::uuid and user_id=p_owner;
    if not found or task.status<>'submitted' then return '{"error":"not_found"}'; end if;
    if p_action='links' then
      return jsonb_build_object('items',coalesce((select jsonb_agg(
        jsonb_build_object('id',id,'created_at',created_at,'expires_at',expires_at,'revoked_at',revoked_at)
        order by created_at desc) from peer_portfolio_links where user_id=p_owner and task_id=task.id),'[]'));
    end if;
    if (select count(*) from peer_portfolio_links where user_id=p_owner and revoked_at is null
      and expires_at>now())>=20 then return '{"error":"limit"}'; end if;
    insert into peer_portfolio_links(user_id,task_id,digest,snapshot)
      values(p_owner,task.id,p_data->>'digest',p_data->'sections') returning * into link;
    return jsonb_build_object('id',link.id,'expires_at',link.expires_at);
  end if;

  select p.* into pitch from peer_pitches p join peer_tasks t on t.id=p.task_id
    where p.id=(p_data->>'pitch_id')::uuid and t.user_id=p_owner and t.status='submitted';
  if not found or not (coalesce(pitch.coaching,'{}') ? 'practice_question')
    then return '{"error":"not_found"}'; end if;
  if p_action='history' then
    return jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(i)-'lease'-'user_id'-'answer_digest'
      order by i.created_at desc) from peer_interview_attempts i
      where i.user_id=p_owner and i.pitch_id=pitch.id),'[]'));
  elsif p_action='claim' then
    perform pg_advisory_xact_lock(hashtextextended(p_owner::text,531781));
    select * into attempt from peer_interview_attempts
      where user_id=p_owner and pitch_id=pitch.id and answer_digest=sha256(convert_to(p_data->>'answer','UTF8')) for update;
    if found then
      if attempt.status='ready' or (attempt.status='generating'
        and attempt.updated_at>now()-interval '5 minutes') then
        return jsonb_build_object('id',attempt.id,'status',attempt.status,'claimed',false);
      end if;
      update peer_interview_attempts set status='generating',lease=gen_random_uuid(),updated_at=now()
        where id=attempt.id returning * into attempt;
    else
      if (select count(*) from peer_interview_attempts where user_id=p_owner
        and created_at>now()-interval '1 day')>=20 then return '{"error":"limit"}'; end if;
      insert into peer_interview_attempts(user_id,pitch_id,answer,answer_digest,question,status)
        values(p_owner,pitch.id,p_data->>'answer',sha256(convert_to(p_data->>'answer','UTF8')),pitch.coaching->>'practice_question','generating') returning * into attempt;
    end if;
    return jsonb_build_object('id',attempt.id,'status',attempt.status,'claimed',true,'lease',attempt.lease,
      'question',attempt.question,'answer',attempt.answer,
      'task',(select brief from peer_tasks where id=pitch.task_id),
      'work',(select content from peer_revisions where task_id=pitch.task_id
        order by created_at desc limit 1));
  elsif p_action='finish' then
    update peer_interview_attempts set status=case when p_data ? 'feedback' then 'ready' else 'failed' end,
      feedback=p_data->'feedback',updated_at=now()
      where id=(p_data->>'id')::uuid and pitch_id=pitch.id and user_id=p_owner
        and lease=(p_data->>'lease')::uuid and status='generating';
    if not found then return '{"error":"conflict"}'; end if;
    return '{"ok":true}';
  end if;
  return '{"error":"not_found"}';
end $$;

revoke all on function public.shift_peer_portfolio(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.shift_peer_portfolio(uuid,text,jsonb) to service_role;
