create table public.peer_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);

create table public.peer_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  shared jsonb not null check (jsonb_typeof(shared) = 'object'),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create table public.peer_invites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null,
  digest text not null unique,
  expires_at timestamptz not null default now() + interval '7 days',
  status text not null default 'open' check (status in ('open','revoked','used')),
  created_at timestamptz not null default now(),
  foreign key (project_id,user_id) references public.peer_projects(id,user_id) on delete cascade
);
create table public.peer_exchanges (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid not null references auth.users(id) on delete cascade,
  project_a uuid not null,
  project_b uuid not null,
  accepted_a boolean not null default false,
  accepted_b boolean not null default false,
  anonymous boolean not null,
  status text not null check (status in ('proposed','active','closed')),
  created_at timestamptz not null default now(),
  check (user_a <> user_b),
  foreign key (project_a,user_a) references public.peer_projects(id,user_id) on delete cascade,
  foreign key (project_b,user_b) references public.peer_projects(id,user_id) on delete cascade
);
create index peer_exchanges_a on public.peer_exchanges(user_a, created_at desc);
create index peer_exchanges_b on public.peer_exchanges(user_b, created_at desc);
create table public.peer_queue (
  user_id uuid primary key references auth.users(id) on delete cascade,
  project_id uuid not null,
  pace text not null check (pace in ('flexible','week','fortnight')),
  created_at timestamptz not null default now(),
  foreign key (project_id,user_id) references public.peer_projects(id,user_id) on delete cascade
);
create table public.peer_messages (
  id uuid primary key default gen_random_uuid(),
  exchange_id uuid not null references public.peer_exchanges on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid references public.peer_messages on delete cascade,
  kind text not null check (kind in ('question','feedback','reply','deliverable','pitch')),
  body text not null check (char_length(body) between 1 and 8000),
  useful_at timestamptz,
  created_at timestamptz not null default now()
);
create index peer_messages_exchange on public.peer_messages(exchange_id,created_at);
create table public.peer_reads (
  exchange_id uuid not null references public.peer_exchanges on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (exchange_id,user_id)
);
create table public.peer_reports (
  message_id uuid not null references public.peer_messages on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 500),
  created_at timestamptz not null default now(),
  primary key (message_id,user_id)
);
create table public.peer_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  exchange_id uuid not null references public.peer_exchanges on delete cascade,
  project_id uuid not null references public.peer_projects on delete cascade,
  feedback_id uuid not null references public.peer_messages on delete cascade,
  brief jsonb,
  status text not null check (status in ('generating','failed','ready','active','submitted')),
  lease uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default now(),
  draft text not null default '',
  unique (user_id, feedback_id)
);
create index peer_tasks_owner on public.peer_tasks(user_id,updated_at desc);
create table public.peer_revisions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.peer_tasks on delete cascade,
  content text not null check (char_length(content) between 1 and 12000),
  created_at timestamptz not null default now()
);
create table public.peer_pitches (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.peer_tasks on delete cascade,
  content text not null check (char_length(content) between 1 and 8000),
  coaching jsonb,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['peer_profiles','peer_projects','peer_invites','peer_exchanges',
    'peer_queue','peer_messages','peer_reads','peer_reports','peer_tasks','peer_revisions','peer_pitches']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end $$;

create function public.shift_peer(p_owner uuid,p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  project peer_projects%rowtype;
  invite peer_invites%rowtype;
  exchange peer_exchanges%rowtype;
  msg peer_messages%rowtype;
  task peer_tasks%rowtype;
  pitch peer_pitches%rowtype;
  subject uuid;
  peer uuid;
  match_project uuid;
  match_user uuid;
  result jsonb;
begin
  if p_action = 'overview' then
    return jsonb_build_object(
      'profile', (select data from peer_profiles where user_id=p_owner),
      'projects', coalesce((select jsonb_agg(to_jsonb(p)-'user_id' order by updated_at desc)
        from peer_projects p where p.user_id=p_owner),'[]'),
      'invites', coalesce((select jsonb_agg(to_jsonb(i)-'digest'-'user_id' order by created_at desc)
        from peer_invites i where i.user_id=p_owner),'[]'),
      'queue', (select to_jsonb(q)-'user_id' from peer_queue q where q.user_id=p_owner),
      'exchanges', coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'status',e.status,
        'anonymous',e.anonymous,'accepted',case when e.user_a=p_owner then e.accepted_a else e.accepted_b end,
        'unread',(select count(*) from peer_messages m where m.exchange_id=e.id and m.user_id<>p_owner
          and m.created_at>coalesce((select seen_at from peer_reads s where s.exchange_id=e.id
            and s.user_id=p_owner),'-infinity')))
        order by e.created_at desc) from peer_exchanges e where p_owner in (e.user_a,e.user_b)),'[]')
    );
  elsif p_action = 'profile' then
    insert into peer_profiles(user_id,data) values(p_owner,p_data)
      on conflict (user_id) do update set data=excluded.data,updated_at=now();
    return '{"ok":true}';
  elsif p_action = 'project' then
    if p_data->>'id' is null then
      if (select count(*) from peer_projects where user_id=p_owner)>=30 then return '{"error":"limit"}'; end if;
      insert into peer_projects(user_id,data,shared) values(p_owner,p_data->'project',p_data->'shared')
        returning * into project;
    else
      update peer_projects set data=p_data->'project',shared=p_data->'shared',updated_at=now()
        where id=(p_data->>'id')::uuid and user_id=p_owner returning * into project;
    end if;
    if project.id is null then return '{"error":"not_found"}'; end if;
    return to_jsonb(project)-'user_id';
  elsif p_action = 'revoke' then
    update peer_invites set status='revoked'
      where id=(p_data->>'id')::uuid and user_id=p_owner and status='open';
    return '{"ok":true}';
  elsif p_action = 'cancel_queue' then
    delete from peer_queue where user_id=p_owner;
    return '{"ok":true}';
  elsif p_action in ('invite','join','queue') then
    select * into project from peer_projects where id=(p_data->>'project_id')::uuid and user_id=p_owner;
    if not found then return '{"error":"not_found"}'; end if;
    if not (project.shared ? 'title') then return '{"error":"sharing_required"}'; end if;
    if p_action='invite' then
      if (select count(*) from peer_invites where user_id=p_owner and status='open' and expires_at>now())>=10
        then return '{"error":"limit"}'; end if;
      insert into peer_invites(user_id,project_id,digest) values(p_owner,project.id,p_data->>'digest')
        returning * into invite;
      return to_jsonb(invite)-'digest'-'user_id';
    elsif p_action='join' then
      select * into invite from peer_invites where digest=p_data->>'digest' and status='open'
        and expires_at>now() and user_id<>p_owner for update;
      if not found then return '{"error":"invalid_invite"}'; end if;
      if not exists(select 1 from peer_projects where id=invite.project_id and shared ? 'title')
        then return '{"error":"invalid_invite"}'; end if;
      insert into peer_exchanges(user_a,user_b,project_a,project_b,accepted_a,accepted_b,anonymous,status)
        values(invite.user_id,p_owner,invite.project_id,project.id,true,true,false,'active')
        returning * into exchange;
      update peer_invites set status='used' where id=invite.id;
      return jsonb_build_object('id',exchange.id);
    end if;
    perform pg_advisory_xact_lock(10379542);
    if exists(select 1 from peer_exchanges e where p_owner in (e.user_a,e.user_b) and e.status='proposed') then
      return '{"error":"proposal_pending"}';
    end if;
    if not exists(select 1 from peer_profiles p where p.user_id=p_owner
      and jsonb_array_length(p.data->'offers')>0 and jsonb_array_length(p.data->'goals')>0)
      then return '{"error":"skills_required"}'; end if;
    insert into peer_queue(user_id,project_id,pace) values(p_owner,project.id,p_data->>'pace')
      on conflict (user_id) do update set project_id=excluded.project_id,pace=excluded.pace;
    select q.user_id,q.project_id into match_user,match_project
    from peer_queue q join peer_profiles them on them.user_id=q.user_id
    join peer_profiles me on me.user_id=p_owner
    join peer_projects qproject on qproject.id=q.project_id and qproject.shared ? 'title'
    cross join lateral (
      select
        (select count(*) from jsonb_array_elements_text(me.data->'offers') s where (them.data->'goals') ? s.value) offered,
        (select count(*) from jsonb_array_elements_text(them.data->'offers') s where (me.data->'goals') ? s.value) wanted
    ) score
    where q.user_id<>p_owner and score.offered>0 and score.wanted>0
      and not exists(select 1 from peer_exchanges e where e.user_a in (p_owner,q.user_id)
        and e.user_b in (p_owner,q.user_id))
    order by (score.offered+score.wanted)*10 + (q.pace=p_data->>'pace')::int*2 desc,q.created_at,q.user_id
    limit 1;
    if match_user is null then return '{"status":"waiting"}'; end if;
    insert into peer_exchanges(user_a,user_b,project_a,project_b,anonymous,status)
      values(p_owner,match_user,project.id,match_project,true,'proposed') returning * into exchange;
    delete from peer_queue where user_id in (p_owner,match_user);
    return jsonb_build_object('id',exchange.id,'status','proposed');
  end if;

  subject := (p_data->>'exchange_id')::uuid;
  select * into exchange from peer_exchanges e where e.id=subject and p_owner in (e.user_a,e.user_b);
  if not found then return '{"error":"not_found"}'; end if;
  peer := case when exchange.user_a=p_owner then exchange.user_b else exchange.user_a end;

  if p_action in ('accept','close') then
    if p_action='close' then
      update peer_exchanges set status='closed' where id=subject;
    else
      update peer_exchanges set
        accepted_a=accepted_a or user_a=p_owner,accepted_b=accepted_b or user_b=p_owner,
        status=case when (accepted_a or user_a=p_owner) and (accepted_b or user_b=p_owner)
          then 'active' else status end where id=subject and status='proposed';
    end if;
    return '{"ok":true}';
  end if;
  if exchange.status<>'active' then return '{"error":"exchange_inactive"}'; end if;
  select * into project from peer_projects
    where id=case when exchange.user_a=p_owner then exchange.project_a else exchange.project_b end;

  if p_action='exchange' then
    insert into peer_reads(exchange_id,user_id) values(subject,p_owner)
      on conflict (exchange_id,user_id) do update set seen_at=now();
    return jsonb_build_object(
      'id',subject,'anonymous',exchange.anonymous,'my_project',project.shared,
      'peer_name',case when exchange.anonymous then null else
        (select case when data->>'visibility'='name' then data->>'display_name' end from peer_profiles where user_id=peer) end,
      'peer_project',(select shared from peer_projects where id=case when exchange.user_a=p_owner
        then exchange.project_b else exchange.project_a end),
      'messages',coalesce((select jsonb_agg((to_jsonb(m)-'user_id') ||
        jsonb_build_object('mine',m.user_id=p_owner) order by m.created_at)
        from peer_messages m where m.exchange_id=subject),'[]'),
      'tasks',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'mine',t.user_id=p_owner,
        'status',t.status,'feedback_id',t.feedback_id,'brief',t.brief,'draft',
        case when t.user_id=p_owner then t.draft end,
        'revisions',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at)
          from peer_revisions r where r.task_id=t.id),'[]'),
        'pitches',coalesce((select jsonb_agg((to_jsonb(p)-'coaching') ||
          jsonb_build_object('coaching',case when t.user_id=p_owner then p.coaching end)
          order by p.created_at) from peer_pitches p where p.task_id=t.id),'[]'))
        order by t.updated_at desc) from peer_tasks t where t.exchange_id=subject
        and (t.user_id=p_owner or t.status='submitted')),'[]')
    );
  elsif p_action='message' then
    if p_data->>'parent_id' is not null and not exists(select 1 from peer_messages
      where id=(p_data->>'parent_id')::uuid and exchange_id=subject) then return '{"error":"not_found"}'; end if;
    if (select count(*) from peer_messages where exchange_id=subject and user_id=p_owner
      and created_at>now()-interval '1 minute')>=10 then return '{"error":"limit"}'; end if;
    insert into peer_messages(exchange_id,user_id,parent_id,kind,body)
      values(subject,p_owner,(p_data->>'parent_id')::uuid,p_data->>'kind',p_data->>'body');
    return '{"ok":true}';
  elsif p_action in ('useful','report','task_claim') then
    select * into msg from peer_messages where id=(p_data->>'message_id')::uuid
      and exchange_id=subject and user_id=peer;
    if not found then return '{"error":"not_found"}'; end if;
    if p_action='useful' then
      update peer_messages set useful_at=now() where id=msg.id;
      return '{"ok":true}';
    elsif p_action='report' then
      insert into peer_reports(message_id,user_id,reason) values(msg.id,p_owner,p_data->>'reason')
        on conflict do nothing;
      return '{"ok":true}';
    end if;
    if msg.kind not in ('feedback','question') then return '{"error":"feedback_required"}'; end if;
    insert into peer_tasks(user_id,exchange_id,project_id,feedback_id,status)
      values(p_owner,subject,project.id,msg.id,'generating') on conflict do nothing returning * into task;
    if task.id is null then
      select * into task from peer_tasks where user_id=p_owner and feedback_id=msg.id for update;
      if task.status='failed' or (task.status='generating' and task.updated_at<now()-interval '5 minutes') then
        update peer_tasks set status='generating',lease=gen_random_uuid(),updated_at=now()
          where id=task.id returning * into task;
      else
        return jsonb_build_object('id',task.id,'status',task.status,'claimed',false);
      end if;
    end if;
    return jsonb_build_object('id',task.id,'status',task.status,'claimed',true,'lease',task.lease,
      'project_id',project.id,'project',project.data,'feedback_id',msg.id,'feedback',msg.body);
  end if;

  select * into task from peer_tasks where id=(p_data->>'task_id')::uuid and exchange_id=subject and user_id=p_owner for update;
  if not found then return '{"error":"not_found"}'; end if;
  if p_action='task_finish' then
    if task.status<>'generating' or task.lease<>(p_data->>'lease')::uuid then return '{"error":"conflict"}'; end if;
    update peer_tasks set status=case when p_data ? 'brief' then 'ready' else 'failed' end,
      brief=p_data->'brief',updated_at=now() where id=task.id;
  elsif p_action='task_accept' and task.status='ready' then
    update peer_tasks set status='active',updated_at=now() where id=task.id;
  elsif p_action in ('draft','submit') and task.status in ('active','submitted') then
    if p_action='submit' then
      insert into peer_revisions(task_id,content) values(task.id,p_data->>'content');
    end if;
    update peer_tasks set status=case when p_action='submit' then 'submitted' else status end,
      draft=p_data->>'content',updated_at=now() where id=task.id;
  elsif p_action='pitch' and task.status='submitted' then
    insert into peer_pitches(task_id,content,coaching) values(task.id,p_data->>'content',p_data->'coaching')
      returning * into pitch;
    return jsonb_build_object('id',pitch.id);
  elsif p_action='pitch_context' and task.status='submitted' then
    return jsonb_build_object('brief',task.brief,'work',(select r.content from peer_revisions r
      where r.task_id=task.id order by created_at desc limit 1));
  else
    return '{"error":"conflict"}';
  end if;
  return '{"ok":true}';
end $$;

revoke all on function public.shift_peer(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.shift_peer(uuid,text,jsonb) to service_role;
