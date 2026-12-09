"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { post, workflow } from "@/features/workflow/client";

type Preview = {project_id:string; title:string; summary:string; name:string; discipline:string;
  offers:string[]; goals:string[]; complementary:boolean};
type Request = {id:string; incoming:boolean; title:string; message:string; status:string; exchange_id:string|null};
type Status = {enabled:boolean; previews:{project_id:string;summary:string}[]; requests:Request[]};

export function useDiscovery(owner:string) {
  return useQuery({queryKey:["discovery",owner], queryFn:()=>workflow<Status>("peer/discovery/status"),
    retry:false, refetchInterval:15000});
}

export function Discovery({owner,project,canName}:{owner:string;project?:{id:string;title:string};canName:boolean}) {
  const status=useDiscovery(owner);
  const cache=useQueryClient();
  const [search,setSearch]=useState({query:"",discipline:""});
  const [selected,setSelected]=useState<Preview|null>(null);
  const enabled=status.data?.enabled===true;
  const directory=useQuery({queryKey:["discovery",owner,"browse",search],enabled,
    queryFn:()=>post<{items:Preview[]}>("peer/discovery/browse",search),retry:false});
  const mutation=useMutation({
    mutationFn:({action,body}:{action:string;body:object})=>post("peer/discovery/"+action,body),
    onSuccess:async()=>{await Promise.all([
      cache.invalidateQueries({queryKey:["discovery",owner]}),
      cache.invalidateQueries({queryKey:["peer-overview",owner]})
    ]);},
  });
  function act(action:string,body:object) { mutation.mutate({action,body}); }
  const preview=status.data?.previews.find(item=>item.project_id===project?.id);
  const isCurrent=(request:Request)=>["pending","accepted"].includes(request.status);
  const renderRequest=(request:Request)=><article key={request.id} className="peer-message">
        <p><strong>{request.title}</strong> · {request.incoming?"Incoming":"Sent"} · {request.status}</p>
        <p>{request.message}</p>
        {request.exchange_id&&<Link className="text-link" href={"/dashboard?view=exchanges&exchange="+request.exchange_id}>Open exchange</Link>}
        {request.status==="pending"&&<div className="actions">
          {request.incoming
            ? <><button className="button" disabled={!enabled||mutation.isPending} onClick={()=>act("decision",{id:request.id,action:"accept"})}>Accept and share</button>
                <button className="button button--secondary" disabled={mutation.isPending} onClick={()=>act("decision",{id:request.id,action:"decline"})}>Decline</button></>
            : <button className="button button--secondary" disabled={mutation.isPending} onClick={()=>act("decision",{id:request.id,action:"cancel"})}>Cancel request</button>}
        </div>}
        <details><summary>Safety options</summary>
          <button className="button button--secondary" disabled={mutation.isPending} onClick={()=>act("decision",{id:request.id,action:"block"})}>Block discovery contact</button>
          <form onSubmit={event=>{
            event.preventDefault();
            act("report",{id:request.id,reason:String(new FormData(event.currentTarget).get("reason")??"").trim()});
          }}><label>Reason for reporting<input name="reason" required maxLength={500}/></label>
          <button className="button button--secondary" disabled={mutation.isPending}>Report request</button></form>
        </details>
      </article>;
  return <section className="peer-section" id="explore-connect" aria-labelledby="explore-heading">
    <h2 id="explore-heading">Explore &amp; connect</h2>
    <p>Choose a project you can help with and explain what you hope to learn from its owner.</p>
    {status.isPending&&<p role="status">Checking discovery preferences…</p>}
    {status.isError&&<p role="alert">Discovery is unavailable right now. You can still invite a friend or match anonymously.</p>}
    {status.isSuccess&&<>
      {enabled
        ? <button className="button button--secondary" disabled={mutation.isPending} onClick={()=>act("preferences",{enabled:false})}>Turn off discovery</button>
        : canName
          ? <button className="button" disabled={mutation.isPending} onClick={()=>act("preferences",{enabled:true})}>Opt in to identifiable discovery</button>
          : <Link className="text-link" href="/dashboard?view=profile">Choose a display name preference in your profile</Link>}
      <p className="peer-note">Opting in lets eligible students see your approved project previews, display name, discipline and learning skills. Turning it off removes listings and pending requests. Existing exchanges stay open and people may remember what you shared.</p>
    </>}
    {enabled&&<>
      {project?<details key={project.id+":"+preview?.summary}><summary>{preview?"Edit your listed project":"List your selected project"}</summary>
        <form onSubmit={event=>{
          event.preventDefault();
          const form=new FormData(event.currentTarget);
          act("preview",{project_id:project.id,enabled:true,summary:String(form.get("summary")??"").trim()});
        }}>
          <p><strong>{project.title}</strong> will be visible in discovery. The description below is separate from your private project and files.</p>
          <label>Public preview<textarea name="summary" rows={2} maxLength={280} defaultValue={preview?.summary}
            placeholder="Example: I compared three assembly methods and want feedback on how to weigh cost against maintenance."/></label>
          <label className="peer-checks"><input type="checkbox" required/> I approve this title and preview for discovery.</label>
          <button className="button" disabled={mutation.isPending}>Publish preview</button>
          {preview&&<button type="button" className="button button--secondary" disabled={mutation.isPending}
            onClick={()=>act("preview",{project_id:project.id,enabled:false})}>Remove preview</button>}
        </form>
      </details>:<p>Add a project and approve sharing before publishing a preview or sending requests.</p>}
      <form className="peer-filter" onSubmit={event=>{
        event.preventDefault();
        const form=new FormData(event.currentTarget);
        setSearch({query:String(form.get("query")??"").trim(),discipline:String(form.get("discipline")??"").trim()});
      }}>
        <label>Search projects<input name="query" maxLength={160} placeholder="Title, skill or interest"/></label>
        <label>Discipline<input name="discipline" maxLength={160} placeholder="All disciplines"/></label>
        <button className="button button--secondary">Search</button>
      </form>
      {directory.isPending&&<p role="status">Looking for projects…</p>}
      {directory.isError&&<p role="alert">Could not load projects. <button className="text-link" onClick={()=>void directory.refetch()}>Try again</button></p>}
      {directory.data?.items.length===0&&<p>There are no matching project previews yet. Try a broader search or take the anonymous matching route.</p>}
      <div className="peer-directory">{directory.data?.items.map(item=><article key={item.project_id} className="panel">
        <h3>{item.title}</h3><p>{item.name} · {item.discipline}</p>
        {item.summary&&<p>{item.summary}</p>}
        <p><strong>Can share</strong> {item.offers.join(", ")||"Ask about their project"}</p>
        <p><strong>Wants to learn</strong> {item.goals.join(", ")||"Ask about their goals"}</p>
        {item.complementary&&<p>Your learning goals overlap with a skill this student offers.</p>}
        <button className="button button--secondary" disabled={!preview||mutation.isPending} onClick={()=>setSelected(item)}>Write a request</button>
      </article>)}</div>
      {selected&&project&&<form className="panel" onSubmit={event=>{
        event.preventDefault();
        const form=new FormData(event.currentTarget);
        mutation.mutate({action:"send",body:{sender_project:project.id,recipient_project:selected.project_id,
          message:String(form.get("message")??"").trim()}},{onSuccess:()=>setSelected(null)});
      }}>
        <h3>Connect about {selected.title}</h3>
        <p>You’re offering to share {project.title}. Private project details become available after acceptance.</p>
        <label>Your request<textarea name="message" required maxLength={500} rows={3}
          placeholder="I can share how I evaluated alternatives. I’d like to learn how you prioritised the requirements."/></label>
        <button className="button" disabled={mutation.isPending}>Send connection request</button>
        <button type="button" className="button button--secondary" onClick={()=>setSelected(null)}>Close</button>
      </form>}
    </>}
    {status.data&&<section>
      <h3>Connection requests</h3>
      {!status.data.requests.length&&<p>New requests and their status will appear here.</p>}
      {status.data.requests.filter(isCurrent).map(renderRequest)}
      {status.data.requests.some(request=>!isCurrent(request))&&<details><summary>Past requests</summary>
        {status.data.requests.filter(request=>!isCurrent(request)).map(renderRequest)}
      </details>}
    </section>}
    {mutation.isPending&&<p role="status">Saving your change…</p>}
    {mutation.isSuccess&&<p role="status">Change saved.</p>}
    {mutation.isError&&<p role="alert">{mutation.error.message}</p>}
  </section>;
}
