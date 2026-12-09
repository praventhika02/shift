insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('peer-artifacts','peer-artifacts',false,10485760,
  array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain','image/png','image/jpeg','audio/webm','audio/ogg','audio/wav']);

create table public.peer_artifacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.peer_projects on delete cascade,
  task_id uuid references public.peer_tasks on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  media text not null,
  shared boolean not null default false,
  text_excerpt text,
  speech jsonb,
  created_at timestamptz not null default now(),
  check (num_nonnulls(project_id,task_id)=1)
);
create index peer_artifacts_project on public.peer_artifacts(project_id);
create index peer_artifacts_task on public.peer_artifacts(task_id);
alter table public.peer_artifacts enable row level security;
revoke all on public.peer_artifacts from public,anon,authenticated;
grant select,insert,update,delete on public.peer_artifacts to service_role;

create function public.shift_peer_asset(p_owner uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  project public.peer_projects%rowtype;
  task public.peer_tasks%rowtype;
  asset public.peer_artifacts%rowtype;
  ref uuid := (p_data->>'subject')::uuid;
begin
  if p_action='list' and p_data->>'kind'='exchange' then
    select p.* into project from peer_exchanges e join peer_projects p
      on p.id=case when e.user_a=p_owner then e.project_b else e.project_a end
      where e.id=ref and e.status='active' and p_owner in(e.user_a,e.user_b) and p.shared ? 'title';
    if not found then return jsonb_build_object('items','[]'::jsonb); end if;
    return jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',a.id,'name',a.name,'media',a.media,'mine',false,'shared',true,
      'has_text',a.text_excerpt is not null,'speech',case when a.user_id=p_owner then a.speech end) order by a.created_at)
      from peer_artifacts a where a.project_id=project.id and a.shared),'[]'));
  end if;
  if p_action in ('prepare','list') then
    if p_data->>'kind'='project' then
      select * into project from peer_projects where id=ref;
      if not found or (project.user_id<>p_owner and (p_action='prepare' or not (project.shared ? 'title') or not exists(
        select 1 from peer_exchanges e where e.status='active' and
        ((e.project_a=ref and e.user_b=p_owner) or (e.project_b=ref and e.user_a=p_owner))
      ))) then return '{"error":"not_found"}'; end if;
    else
      select * into task from peer_tasks where id=ref and status='submitted';
      if not found or (task.user_id<>p_owner and (p_action='prepare' or not exists(
        select 1 from peer_exchanges e where e.id=task.exchange_id and e.status='active' and p_owner in (e.user_a,e.user_b)
      ))) then return '{"error":"not_found"}'; end if;
    end if;
    if p_action='list' then
      return jsonb_build_object('items',coalesce((select jsonb_agg(
        jsonb_build_object('id',a.id,'name',a.name,'media',a.media,'mine',a.user_id=p_owner,'shared',a.shared,
          'has_text',a.text_excerpt is not null,'speech',case when a.user_id=p_owner then a.speech end) order by a.created_at)
        from peer_artifacts a where (a.project_id=project.id or a.task_id=task.id)
        and (a.user_id=p_owner or a.shared)),'[]'));
    end if;
    if (select count(*) from peer_artifacts a where a.project_id=project.id or a.task_id=task.id)>=12
      then return '{"error":"limit"}'; end if;
    return '{"ok":true}';
  elsif p_action='save' then
    if p_data->>'kind'='project' then
      select * into project from peer_projects where id=ref and user_id=p_owner for update;
      if not found then return '{"error":"not_found"}'; end if;
    else
      select * into task from peer_tasks where id=ref and user_id=p_owner and status='submitted' for update;
      if not found then return '{"error":"not_found"}'; end if;
    end if;
    if (select count(*) from peer_artifacts a where a.project_id=project.id or a.task_id=task.id)>=12
      then return '{"error":"limit"}'; end if;
    insert into peer_artifacts(id,user_id,project_id,task_id,name,media,shared,text_excerpt)
      values((p_data->>'id')::uuid,p_owner,project.id,task.id,p_data->>'name',p_data->>'media',
        (p_data->>'shared')::boolean,p_data->>'text_excerpt');
    return '{"ok":true}';
  end if;
  select * into asset from peer_artifacts where id=(p_data->>'id')::uuid;
  if not found then return '{"error":"not_found"}'; end if;
  if p_action in ('remove','visibility','purge','transcript') then
    if asset.user_id<>p_owner then return '{"error":"not_found"}'; end if;
    if p_action='transcript' then
      update peer_artifacts set speech=p_data->'speech' where id=asset.id;
      return p_data->'speech';
    end if;
    if p_action='purge' then
      delete from peer_artifacts where id=asset.id;
      return '{"ok":true}';
    end if;
    if p_action='visibility' then
      update peer_artifacts set shared=(p_data->>'shared')::boolean where id=asset.id;
      return '{"ok":true}';
    end if;
  elsif p_action='access' then
    if asset.user_id<>p_owner and (not asset.shared or not exists(
      select 1 from peer_exchanges e
      left join peer_projects p on p.id=asset.project_id
      left join peer_tasks t on t.id=asset.task_id
      where e.status='active' and p_owner in(e.user_a,e.user_b) and (
        (p.id in(e.project_a,e.project_b) and p.shared ? 'title') or
        (t.exchange_id=e.id and t.status='submitted')
      )
    )) then return '{"error":"not_found"}'; end if;
  else
    return '{"error":"not_found"}';
  end if;
  return to_jsonb(asset)-'text_excerpt';
end $$;

revoke all on function public.shift_peer_asset(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.shift_peer_asset(uuid,text,jsonb) to service_role;
