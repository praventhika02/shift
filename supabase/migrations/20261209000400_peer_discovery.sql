create table public.peer_discovery_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false
);
create table public.peer_discovery_previews (
  project_id uuid primary key,
  user_id uuid not null,
  summary text not null check (length(summary) <= 280),
  foreign key (project_id,user_id) references public.peer_projects(id,user_id) on delete cascade
);
create table public.peer_discovery_requests (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null,
  recipient uuid not null,
  sender_project uuid not null,
  recipient_project uuid not null,
  sender_title text not null,
  recipient_title text not null,
  message text not null check (length(message) between 1 and 500),
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled','unavailable')),
  exchange_id uuid references public.peer_exchanges on delete set null,
  created_at timestamptz not null default now(),
  check (sender<>recipient),
  foreign key (sender_project,sender) references public.peer_projects(id,user_id) on delete cascade,
  foreign key (recipient_project,recipient) references public.peer_projects(id,user_id) on delete cascade
);
create unique index peer_discovery_pending_pair on public.peer_discovery_requests
  (least(sender,recipient),greatest(sender,recipient)) where status='pending';
create index peer_discovery_inbox on public.peer_discovery_requests(recipient,created_at desc);
create index peer_discovery_outbox on public.peer_discovery_requests(sender,created_at desc);
create table public.peer_discovery_blocks (
  owner uuid references auth.users(id) on delete cascade,
  target uuid references auth.users(id) on delete cascade,
  primary key(owner,target), check(owner<>target)
);
create table public.peer_discovery_reports (
  reporter uuid references auth.users(id) on delete cascade,
  request_id uuid references public.peer_discovery_requests on delete cascade,
  reason text not null check(length(reason) between 1 and 500),
  created_at timestamptz not null default now(),
  primary key(reporter,request_id)
);

create view public.peer_discovery_eligible with (security_invoker=true) as
  select p.user_id, p.data from public.peer_profiles p
  join public.peer_discovery_preferences d using(user_id)
  where d.enabled and p.data->>'visibility'='name';

create function public.shift_peer_discovery(p_owner uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  eligible boolean;
  mine peer_projects%rowtype;
  target peer_projects%rowtype;
  req peer_discovery_requests%rowtype;
  other_user uuid;
  new_exchange uuid;
  wanted text := coalesce(p_data->>'query','');
  discipline text := coalesce(p_data->>'discipline','');
begin
  if p_action not in ('status','browse') then
    perform pg_advisory_xact_lock(732419901);
  end if;
  if p_action='preferences' then
    if coalesce((p_data->>'enabled')::boolean,false) and not exists (
      select 1 from peer_profiles where user_id=p_owner and data->>'visibility'='name'
    ) then return '{"error":"discovery_ineligible"}'; end if;
    insert into peer_discovery_preferences values(p_owner,(p_data->>'enabled')::boolean)
      on conflict(user_id) do update set enabled=excluded.enabled;
    if not (p_data->>'enabled')::boolean then
      update peer_discovery_requests set status='unavailable'
        where status='pending' and p_owner in (sender,recipient);
    end if;
    return '{"ok":true}';
  end if;
  select exists(select 1 from peer_discovery_eligible where user_id=p_owner) into eligible;
  if p_action='status' then
    return jsonb_build_object('enabled',eligible,'previews',coalesce((
      select jsonb_agg(jsonb_build_object('project_id',project_id,'summary',summary))
      from peer_discovery_previews where user_id=p_owner),'[]'),
      'requests',coalesce((select jsonb_agg(item) from (
        select jsonb_build_object('id',r.id,'incoming',r.recipient=p_owner,
          'title',case when r.recipient=p_owner then r.sender_title else r.recipient_title end,
          'message',r.message,'exchange_id',r.exchange_id,'status',
          case when r.status='pending' and (
            not exists(select 1 from peer_discovery_eligible where user_id=r.sender)
            or not exists(select 1 from peer_discovery_eligible where user_id=r.recipient)
            or not (p.shared ? 'title' and q.shared ? 'title')
            or not exists(select 1 from peer_discovery_previews where project_id=r.sender_project)
            or not exists(select 1 from peer_discovery_previews where project_id=r.recipient_project)
          ) then 'unavailable' else r.status end) item
        from peer_discovery_requests r join peer_projects p on p.id=r.sender_project
        join peer_projects q on q.id=r.recipient_project
        where p_owner in(r.sender,r.recipient)
        order by r.created_at desc limit 50
      ) inbox),'[]'));
  elsif p_action='browse' then
    if not eligible then return '{"error":"discovery_ineligible"}'; end if;
    return jsonb_build_object('items',coalesce((select jsonb_agg(item) from (
      select jsonb_build_object('project_id',p.id,'title',p.data->>'title','summary',v.summary,
        'name',e.data->>'display_name','discipline',e.data->>'discipline',
        'offers',e.data->'offers','goals',e.data->'goals',
        'complementary',coalesce(e.data->'offers','[]') ?| array(
          select jsonb_array_elements_text(coalesce(me.data->'goals','[]')))) item
      from peer_discovery_previews v join peer_projects p on p.id=v.project_id
      join peer_discovery_eligible e on e.user_id=v.user_id
      join peer_discovery_eligible me on me.user_id=p_owner
      where v.user_id<>p_owner and p.shared ? 'title'
        and not exists(select 1 from peer_discovery_blocks b where
          (b.owner=p_owner and b.target=v.user_id) or (b.target=p_owner and b.owner=v.user_id))
        and (discipline='' or lower(e.data->>'discipline')=lower(discipline))
        and (wanted='' or strpos(lower(concat_ws(' ',p.data->>'title',e.data->>'discipline',
          e.data->>'interests',e.data->>'skills',e.data->>'offers', e.data->>'goals')),lower(wanted))>0)
      order by (coalesce(e.data->'offers','[]') ?| array(select jsonb_array_elements_text(coalesce(me.data->'goals','[]')))) desc, p.updated_at desc limit 40
    ) matches),'[]'));
  elsif p_action='preview' then
    select * into mine from peer_projects where id=(p_data->>'project_id')::uuid and user_id=p_owner;
    if not found then return '{"error":"not_found"}'; end if;
    if (p_data->>'enabled')::boolean then
      if not eligible or not mine.shared ? 'title' then return '{"error":"discovery_ineligible"}'; end if;
      insert into peer_discovery_previews values(mine.id,p_owner,p_data->>'summary')
        on conflict(project_id) do update set summary=excluded.summary;
    else
      delete from peer_discovery_previews where project_id=mine.id;
      update peer_discovery_requests set status='unavailable' where status='pending'
        and mine.id in (sender_project,recipient_project);
    end if;
    return '{"ok":true}';
  elsif p_action='send' then
    select * into mine from peer_projects where id=(p_data->>'sender_project')::uuid and user_id=p_owner;
    select * into target from peer_projects where id=(p_data->>'recipient_project')::uuid;
    other_user := target.user_id;
    if mine.id is null or other_user is null or other_user=p_owner then return '{"error":"not_found"}'; end if;
  else
    select * into req from peer_discovery_requests where id=(p_data->>'id')::uuid
      and p_owner in(sender,recipient);
    if not found then return '{"error":"not_found"}'; end if;
    other_user := case when req.sender=p_owner then req.recipient else req.sender end;
    if p_action='block' then
      insert into peer_discovery_blocks values(p_owner,other_user) on conflict do nothing;
      update peer_discovery_requests set status='unavailable' where status='pending'
        and p_owner in(sender,recipient) and other_user in(sender,recipient);
      return '{"ok":true}';
    elsif p_action='report' then
      insert into peer_discovery_reports(reporter,request_id,reason)
        values(p_owner,req.id,p_data->>'reason') on conflict do nothing;
      return '{"ok":true}';
    end if;
    if req.status<>'pending' then return '{"error":"conflict"}'; end if;
    if (p_action='cancel' and req.sender=p_owner) or (p_action='decline' and req.recipient=p_owner) then
      update peer_discovery_requests set status=case when p_action='cancel' then 'cancelled' else 'declined' end
        where id=req.id;
      return '{"ok":true}';
    end if;
    if p_action<>'accept' or req.recipient<>p_owner then return '{"error":"not_found"}'; end if;
    select * into mine from peer_projects where id=req.recipient_project;
    select * into target from peer_projects where id=req.sender_project;
  end if;
  perform 1 from peer_profiles where user_id in(p_owner,other_user) order by user_id for share;
  perform 1 from peer_projects where id in(mine.id,target.id) order by id for share;
  if (select count(*) from peer_discovery_eligible where user_id in(p_owner,other_user))<>2
    or (select count(*) from peer_discovery_previews v join peer_projects p on p.id=v.project_id
      where p.id in(mine.id,target.id) and p.shared ? 'title')<>2
    or exists(select 1 from peer_discovery_blocks blocked where
      (blocked.owner=p_owner and blocked.target=other_user) or (blocked.target=p_owner and blocked.owner=other_user))
  then
    update peer_discovery_requests set status='unavailable' where id=req.id;
    return '{"error":"discovery_ineligible"}';
  end if;
  if p_action='send' then
    if (select count(*) from peer_discovery_requests where sender=p_owner
      and created_at>now()-interval '1 day')>=8 then return '{"error":"limit"}'; end if;
    insert into peer_discovery_requests(sender,recipient,sender_project,recipient_project,sender_title,recipient_title,message)
      values(p_owner,other_user,mine.id,target.id,mine.data->>'title',target.data->>'title',p_data->>'message')
      on conflict do nothing returning id into new_exchange;
    if new_exchange is null then return '{"error":"conflict"}'; end if;
    return jsonb_build_object('id',new_exchange);
  end if;
  insert into peer_exchanges(user_a,user_b,project_a,project_b,accepted_a,accepted_b,anonymous,status)
    values(req.sender,req.recipient,req.sender_project,req.recipient_project,true,true,false,'active')
    returning id into new_exchange;
  update peer_discovery_requests set status='accepted',exchange_id=new_exchange where id=req.id;
  return jsonb_build_object('exchange_id',new_exchange);
end $$;

do $$
declare t text;
begin
  foreach t in array array['peer_discovery_preferences','peer_discovery_previews','peer_discovery_requests',
    'peer_discovery_blocks','peer_discovery_reports']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select,insert,update,delete on public.%I to service_role',t);
  end loop;
end $$;
revoke all on public.peer_discovery_eligible from public,anon,authenticated;
grant select on public.peer_discovery_eligible to service_role;
revoke all on function public.shift_peer_discovery(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.shift_peer_discovery(uuid,text,jsonb) to service_role;


create function public.shift_discovery_invalidate()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if tg_table_name='peer_profiles' then
    if new.data->>'visibility' is distinct from 'name' then
      update peer_discovery_preferences set enabled=false where user_id=new.user_id;
      update peer_discovery_requests set status='unavailable' where status='pending'
        and new.user_id in(sender,recipient);
    end if;
  elsif not (new.shared ? 'title') or old.data->>'title' is distinct from new.data->>'title' then
    delete from peer_discovery_previews where project_id=new.id;
    update peer_discovery_requests set status='unavailable' where status='pending'
      and new.id in(sender_project,recipient_project);
  end if;
  return new;
end $$;
create trigger peer_profile_discovery_invalidation after update of data on public.peer_profiles
for each row execute function public.shift_discovery_invalidate();
create trigger peer_project_discovery_invalidation after update of data,shared on public.peer_projects
for each row execute function public.shift_discovery_invalidate();
revoke all on function public.shift_discovery_invalidate() from public,anon,authenticated;
