"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { post } from "@/features/workflow/client";

type Sections = [string, string][];
type Link = { id: string; expires_at: string };
type Practice = { id: string; question: string; answer: string; status: string; feedback: Record<string,string> | null };

export function PortfolioViewer() {
  const [result,setResult]=useState<Sections|null>(null);
  const [status,setStatus]=useState("Opening portfolio…");
  useEffect(()=>{
    let request: AbortController | undefined;
    function openLink() {
      request?.abort();
      const token=location.hash.slice(1);
      if (!token) {
        queueMicrotask(()=>setStatus("Open the full link shared by the student."));
        return;
      }
      const active=new AbortController();
      request=active;
      void fetch("/api/portfolio", {
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token}),
        signal:active.signal,
      }).then(async response=>{
        if (!response.ok) throw new Error();
        const payload=await response.json();
        if (!active.signal.aborted) setResult(payload.sections);
      }).catch(()=>{
        if (active.signal.aborted) return;
        setResult(null);
        setStatus("This link is unavailable. Ask the student for a new link.");
      }).finally(()=>{
        if (!active.signal.aborted) history.replaceState(null,"",location.pathname);
      });
    }
    let mounted=true;
    queueMicrotask(()=>{if(mounted)openLink();});
    window.addEventListener("hashchange",openLink);
    return ()=>{
      mounted=false;
      request?.abort();
      window.removeEventListener("hashchange",openLink);
    };
  },[]);
  return <main className="panel"><h1>SHIFT practice portfolio</h1>
    {result ? result.map(([label,body])=><section key={label}><h2>{label}</h2><p className="whitespace-pre-wrap">{body}</p></section>)
      : <p role="status">{status}</p>}
    <p>Student work from a simulated workplace exercise.</p>
  </main>;
}

export function ReportSharing({task,exchange}:{task:string;exchange:string}) {
  const cache=useQueryClient();
  const [open,setOpen]=useState(false);
  const [link,setLink]=useState("");
  const key=["peer-report-links",task];
  const scope={task_id:task,exchange_id:exchange};
  const links=useQuery({queryKey:key,queryFn:()=>post<{items:Link[]}>("peer/report-links",scope),enabled:open,gcTime:0});
  const write=useMutation({
    mutationFn:({action,body}:{action:string;body:object})=>post<{token?:string}>("peer/"+action,body),
    onSuccess:async data=>{
      setLink(data.token ? new URL("/portfolio#"+data.token,location.origin).href : "");
      await cache.invalidateQueries({queryKey:key});
    },
  });
  return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>Share a private portfolio link</summary>
    <p>Anyone with the link can view a seven-day snapshot of your work. Peer messages and recordings stay private.</p>
    <form onSubmit={event=>{
      event.preventDefault();
      const input=new FormData(event.currentTarget);
      write.mutate({action:"share-report",body:{...scope,include_pitch:input.has("pitch"),include_coaching:input.has("coaching")}});
    }}>
      <label><input type="checkbox" name="pitch"/> Include my written pitch</label>
      <label><input type="checkbox" name="coaching"/> Include AI written coaching</label>
      <button className="button" disabled={write.isPending}>Create share link</button>
    </form>
    {link&&<label>Copy this link now<input readOnly value={link} onFocus={event=>event.currentTarget.select()}/></label>}
    {(links.isError||write.isError)&&<p role="alert">Portfolio sharing is unavailable. Try again later.</p>}
    {links.data?.items.map(item=><div className="actions" key={item.id}>
      <span>Expires {new Date(item.expires_at).toLocaleDateString()}</span>
      <button className="button button--secondary" disabled={write.isPending} onClick={()=>write.mutate({action:"revoke-report",body:{id:item.id}})}>Revoke link</button>
    </div>)}
  </details>;
}

export function InterviewPractice({pitch,question}:{pitch:string;question:string}) {
  const [answer,setAnswer]=useState("");
  const [open,setOpen]=useState(false);
  const cache=useQueryClient();
  const key=["peer-interview",pitch];
  const history=useQuery({queryKey:key,queryFn:()=>post<{items:Practice[]}>("peer/interview-history",{pitch_id:pitch}),enabled:open,gcTime:0});
  const submit=useMutation({
    mutationFn:()=>post<{status:string}>("peer/interview",{pitch_id:pitch,answer:answer.trim()}),
    onSettled:()=>cache.invalidateQueries({queryKey:key}),
  });
  return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>Practise answering a follow-up</summary>
    <p>{question}</p>
    <form onSubmit={event=>{event.preventDefault();submit.mutate();}}>
      <label>Your written answer<textarea rows={3} maxLength={8000} value={answer} onChange={event=>setAnswer(event.target.value)} required/></label>
      <button className="button" disabled={submit.isPending||!answer.trim()}>{submit.isPending?"Preparing coaching…":"Get written coaching"}</button>
    </form>
    {(history.isError||submit.isError)&&<p role="alert">Interview practice is unavailable. Your answer is still here.</p>}
    {history.data?.items.map(item=><section key={item.id}><h5>{item.question}</h5><p>{item.answer}</p>
      {item.feedback ? Object.entries(item.feedback).map(([name,body])=><p key={name}><strong>{name.replaceAll("_"," ")}</strong> {body}</p>)
      : <p>{item.status==="generating"?"Coaching in progress. Reopen this section to check.":"Coaching unavailable. Submit the same answer to retry."}</p>}
    </section>)}
  </details>;
}
