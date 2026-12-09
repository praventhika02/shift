"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Character } from "@/components/character";
import { Discovery, useDiscovery } from "./discovery";
import { ProfileWizard } from "./profile-wizard";
import { Artefacts, saveArtefact } from "./artefacts";
import { InterviewPractice, ReportSharing } from "./portfolio";
import { monoWav } from "./wav";
import { PitchRehearsal } from "@/features/workflow/pitch-rehearsal";
import { workflow, post } from "@/features/workflow/client";

type Fields = Record<string, string>;
type Project = { id:string; data:{ title:string; consent?:boolean; share_fields?:string[] } & Partial<Fields>; shared:Fields };
type Connection = { id:string; status:string; accepted:boolean; anonymous:boolean; unread:number };
type Profile = { display_name:string; discipline:string; institution:string; year:string; interests:string;
  skills:string[]; offers:string[]; goals:string[]; visibility:string };
type Overview = { profile:Profile|null; projects:Project[]; invites:{id:string;status:string;expires_at:string}[];
  queue:object|null; exchanges:Connection[] };
type Message = { id:string; kind:string; body:string; mine:boolean; parent_id:string|null; useful_at:string|null };
type Task = { id:string; mine:boolean; status:string; feedback_id:string; draft:string|null;
  brief:{title:string;context:string;decision?:string;project_excerpt?:string;learning_objective:string;deliverable:string;effort_minutes:number;
    instructions:string[];criteria:string[];inputs:string[];constraints:string[];assumptions:string[];practice_data:string[]}|null;
  revisions:{id:string;content:string;created_at:string}[]; pitches:{id:string;content:string;coaching:Fields|null}[] };
type Exchange = { id:string; anonymous:boolean; peer_name:string|null; my_project:Fields; peer_project:Fields;
  messages:Message[]; tasks:Task[] };
type Act = (route:string,body?:object)=>Promise<unknown>;
const projectFields = [["description","Project summary"],["problem","Problem addressed"],["contribution","Your contribution"],
  ["methods","Tools and methods"],["output","Existing output or public link"],["goals","What you want to practise"],["feedback_on","What you want feedback on"]] as const;
const stages:Fields = {overview:"Learning workspace",projects:"My projects",connect:"Connections",exchanges:"My exchanges",
  tasks:"Practical tasks",pitch:"Pitch Studio",reports:"Growth reports",profile:"Learning profile"};
const noSubscribe=()=>()=>{};
const serverInvite=()=>"";
const browserInvite=()=>sessionStorage.getItem("shift-peer-invite")??"";
function fields(event:FormEvent<HTMLFormElement>) {event.preventDefault();return new FormData(event.currentTarget);}
const get=(form:FormData,key:string)=>String(form.get(key)??"").trim();
const journey:Fields={profile:"Discover · Set up your learning profile",projects:"Discover · Bring a project",
  connect:"Connect · Find a partner",exchanges:"Exchange · Learn from each other",tasks:"Apply · Make an independent decision",
  pitch:"Pitch · Explain your work",reports:"Demonstrate · Review your progress"};

function ProjectSharePreview({selected,onSave,children}:{selected?:Project;onSave:(event:FormEvent<HTMLFormElement>)=>void;children:React.ReactNode}) {
  const [preview,setPreview]=useState({title:selected?.data.title??"",fields:selected?.data.share_fields??[],values:(selected?.data??{}) as Partial<Fields>});
  return <form onSubmit={onSave} onChange={event=>{
    const form=new FormData(event.currentTarget);
    setPreview({title:get(form,"title"),fields:form.getAll("share").map(String),values:Object.fromEntries(projectFields.map(([key])=>[key,get(form,key)]))});
  }}>
    {children}
    <details><summary>Preview what your exchange partner will see</summary>
      <p><strong>{preview.title||"Your project title"}</strong></p>
      <dl>{projectFields.filter(([key])=>preview.fields.includes(key)&&preview.values[key]).map(([key,label])=><div key={key}><dt>{label}</dt><dd className="whitespace-pre-wrap">{preview.values[key]}</dd></div>)}</dl>
      <p>This is what a connected partner could see after consent. Discovery previews are approved separately in Connections.</p>
    </details>
  </form>;
}

function NextActions({owner,exchanges}:{owner:string;exchanges:Connection[]}) {
  const discovery=useDiscovery(owner);
  const incoming=discovery.data?.requests.filter(item=>item.incoming&&item.status==="pending").length;
  return <section className="peer-section">
    <h2>What’s next</h2>
    <div className="peer-next">
      <Link href="/dashboard?view=connect"><strong>Find a learning partner</strong>
        <span>{incoming ? incoming+" incoming connection "+(incoming===1?"request":"requests") : "Explore projects, match anonymously or invite a friend."}</span></Link>
      {exchanges.length>0&&<>
        <Link href="/dashboard?view=exchanges"><strong>Continue your exchanges</strong>
          <span>{exchanges.reduce((sum,entry)=>sum+entry.unread,0)} unread messages across your exchanges</span></Link>
        <Link href="/dashboard?view=tasks"><strong>Open practical tasks</strong><span>Turn received feedback into professional work.</span></Link>
        <Link href="/dashboard?view=reports"><strong>Find your Growth Reports</strong><span>Revisit your submitted work and feedback.</span></Link>
      </>}
    </div>
  </section>;
}

function Projects({projects,act}:{projects:Project[];act:Act}) {
  const [id,setId]=useState("");
  const selected=projects.find(item=>item.id===id);
  return <section className="panel">
    <label>Project<select value={id} onChange={e=>setId(e.target.value)}><option value="">New project</option>
      {projects.map(p=><option key={p.id} value={p.id}>{p.data.title}</option>)}</select></label>
    <ProjectSharePreview key={id} selected={selected} onSave={event=>{
      const f=fields(event);
      void act("project",{id:id||null,title:get(f,"title"),...Object.fromEntries(projectFields.map(([key])=>[key,get(f,key)])),
        share_fields:f.getAll("share"),consent:f.has("consent")}).then(result=>{
          if(result && typeof result==="object" && "id" in result)setId(String(result.id));
        });
    }}>
      <label>Project title<input name="title" required maxLength={160} placeholder="Example: Campus food waste audit" defaultValue={selected?.data.title}/></label>
      <p>Start with a title and a short summary. Add details if they will help your partner ask a better question.</p>
      <label>Project summary<textarea name="description" rows={3} required maxLength={8000} placeholder="What did you make or investigate? What decision could a partner help you think through?"
        defaultValue={selected?.data.description}/></label>
      <details><summary>Add project details for your partner</summary>
        {projectFields.slice(1).map(([key,label])=><label key={key}>{label}<textarea name={key} rows={2}
          maxLength={key==="problem"||key==="contribution"?2000:1500} defaultValue={selected?.data[key]}/></label>)}
      </details>
      <fieldset className="peer-checks"><legend>Share with your exchange partner</legend>
        <p>Your title and selected fields are shared only after both students agree. Keep confidential and third-party material private.</p>
        {projectFields.map(([key,label])=><label key={key}><input type="checkbox" name="share" value={key}
          defaultChecked={selected?.data.share_fields?.includes(key)}/>{label}</label>)}
        <label><input type="checkbox" name="consent" defaultChecked={selected?.data.consent}/>I have permission to share these details</label>
      </fieldset><button className="button">Save project</button>
    </ProjectSharePreview>
    {selected&&<Artefacts kind="project" subject={selected.id} editable/>}
  </section>;
}

function Connect({owner,data,act}:{owner:string;data:Overview;act:Act}) {
  const router=useRouter();
  const invite=useSyncExternalStore(noSubscribe,browserInvite,serverInvite);
  const [id,setId]=useState("");
  const [pace,setPace]=useState("flexible");
  const [link,setLink]=useState("");
  const share=data.projects.filter(p=>p.shared.title);
  const selected=share.find(project=>project.id===id)??share[0];
  const project_id=selected?.id;
  return <section className="panel">
    {share.length?<label>Project to share<select value={project_id} onChange={e=>setId(e.target.value)}>
      {share.map(p=><option key={p.id} value={p.id}>{p.data.title}</option>)}</select></label>:
      <p><Link className="text-link" href="/dashboard?view=projects">Prepare a project to share</Link> before you connect.</p>}
    {invite&&<div className="notice"><p>Accepting shares your selected project fields with the student who invited you.</p>
      <button className="button" disabled={!project_id} onClick={()=>void act("join",{project_id,token:invite}).then(result=>{
        if(result){sessionStorage.removeItem("shift-peer-invite");router.push("/dashboard?view=exchanges");}})}>Accept invitation</button></div>}
    <nav className="peer-journey" aria-label="Connection options">
      <a href="#explore-connect">Explore &amp; connect</a>
      <a href="#anonymous-match">Anonymous match</a>
      <a href="#friend-invite">Invite a friend</a>
    </nav>
    <Discovery owner={owner} canName={data.profile?.visibility==="name"} project={selected&&{id:selected.id,title:selected.data.title}}/>
    <div className="dashboard-grid">
      <article className="panel" id="friend-invite"><h2>Invite a friend</h2><p>Your friend signs in and chooses what they want to share.</p>
        <button className="button" disabled={!project_id} onClick={()=>void act("invite",{project_id}).then(result=>{
          if(result&&typeof result==="object"&&"token" in result)setLink(new URL("/connect#"+result.token,window.location.origin).href);
        })}>Create invitation</button>
        {link&&<label>Invitation link<input readOnly value={link} onFocus={e=>e.target.select()}/></label>}
        {data.invites.map(item=><p key={item.id}>{item.status==="open"&&new Date(item.expires_at)<new Date()?"Expired":item.status}{" "}
          {item.status==="open"&&<button className="button button--secondary" onClick={()=>void act("revoke",{id:item.id})}>Revoke</button>}</p>)}
      </article>
      <article className="panel" id="anonymous-match"><h2>Match anonymously</h2>
        <p>Both students must offer a skill the other wants to practise. Names stay private.</p>
        {data.queue?<><p role="status">Waiting for a complementary student.</p><button className="button button--secondary" onClick={()=>void act("cancel")}>Cancel request</button></>:
          <><label>Participation pace<select value={pace} onChange={e=>setPace(e.target.value)}>
            <option value="flexible">Flexible</option><option value="week">A week</option><option value="fortnight">Two weeks</option>
          </select></label><button className="button" disabled={!project_id} onClick={()=>void act("queue",{project_id,pace})}>Request match</button></>}
      </article>
    </div>
    {data.exchanges.filter(e=>e.status==="proposed").map(e=><div key={e.id} className="notice">
      <p>{e.accepted?"Waiting for the other student to accept.":"A complementary student is available. Both must accept before sharing."}</p>
      <button className="button" disabled={e.accepted} onClick={()=>void act("connection",{exchange_id:e.id,action:"accept"})}>Accept match</button>
      <button className="button button--secondary" onClick={()=>void act("connection",{exchange_id:e.id,action:"close"})}>Decline</button>
    </div>)}
  </section>;
}

function Work({task,scope,source,act}:{task:Task;scope:object;source?:Message;act:Act}) {
  const brief=task.brief;
  if(!brief)return <p role="status">{task.status==="failed"?"Generation failed. Retry from the original peer feedback.":"Preparing your task."}</p>;
  const ids={...scope,task_id:task.id};
  return <article className="panel"><h3>{brief.title}</h3><p className="eyebrow">AI-generated task · {brief.effort_minutes} min</p>
    {source&&<blockquote>Human peer feedback · {source.body}</blockquote>}
    <p>{brief.context}</p>{brief.decision&&<p className="notice"><strong>Your decision</strong> · {brief.decision}</p>}
    {brief.project_excerpt&&<details><summary>Project evidence for this task</summary><blockquote>{brief.project_excerpt}</blockquote></details>}
    <p>Practise · {brief.learning_objective}</p>
    <ol>{brief.instructions.map(item=><li key={item}>{item}</li>)}</ol>
    <p>Submit · {brief.deliverable}</p><ul>{brief.criteria.map(item=><li key={item}>{item}</li>)}</ul>
    <details><summary>Inputs, constraints and assumptions</summary><ul>{[...brief.inputs,...brief.constraints,...brief.assumptions]
      .map((item,i)=><li key={i}>{item}</li>)}</ul></details>
    {brief.practice_data.length>0&&<div className="notice"><strong>Synthetic practice inputs</strong><ul>
      {brief.practice_data.map(item=><li key={item}>{item}</li>)}</ul></div>}
    {task.mine&&task.status==="ready"&&<button className="button" onClick={()=>void act("confirm",ids)}>Begin task</button>}
    {task.mine&&["active","submitted"].includes(task.status)&&<form onSubmit={event=>{
      const button=(event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null;
      const f=fields(event);void act("submission",{...ids,action:button?.value||"draft",content:get(f,"content")});
    }}>
      <label>Your work sample<textarea name="content" defaultValue={task.draft??""} required maxLength={12000} rows={5}/></label>
      <div className="actions"><button className="button button--secondary" value="draft">Save draft</button>
        <button className="button" value="submit">{task.status==="submitted"?"Submit revision":"Submit work"}</button></div>
    </form>}
    {task.status==="submitted"&&<Artefacts kind="task" subject={task.id} editable={task.mine}/>}
    {task.revisions.map((r,index)=><details key={r.id}><summary>Submitted version {index+1}</summary><p className="whitespace-pre-wrap">{r.content}</p></details>)}
  </article>;
}

function Pitch({task,scope,act}:{task:Task;scope:object;act:Act}) {
  const [clip,setClip]=useState<Blob|null>(null);
  const [agree,setAgree]=useState(false);
  const [uploading,setUploading]=useState(false);
  const [recordStatus,setRecordStatus]=useState("");
  const cache=useQueryClient();
  async function saveRecording() {
    if (!clip || !agree) return;
    setUploading(true);setRecordStatus("");
    try {
      await saveArtefact("task",task.id,await monoWav(clip),"pitch-rehearsal-"+Date.now()+".wav",true);
      await cache.invalidateQueries({queryKey:["peer-files","task",task.id]});
      setRecordStatus("Recording shared with your partner.");
      setAgree(false);
      setClip(null);
    } catch (error) {setRecordStatus(error instanceof Error?error.message:"Could not save the recording.");}
    finally {setUploading(false);}
  }
  return <article className="panel"><h3>{task.brief?.title}</h3>
    <p>In 60–90 seconds, explain the problem, your recommendation, its evidence and trade-offs.</p><PitchRehearsal onRecorded={setClip}/>
    {clip&&<div className="peer-checks">
      <label><input type="checkbox" checked={agree} onChange={event=>setAgree(event.target.checked)}/>Share this recording with my partner</label>
      <button className="button" disabled={!agree||uploading} onClick={()=>void saveRecording()}>{uploading?"Uploading…":"Submit recording"}</button>
    </div>}
    {recordStatus&&<p role="status">{recordStatus}</p>}
    <Artefacts kind="task" subject={task.id}/>
    <form onSubmit={event=>{const f=fields(event);void act("pitch",{...scope,task_id:task.id,content:get(f,"pitch"),request_coaching:f.has("coaching")});}}>
      <label>Written pitch<textarea name="pitch" rows={4} maxLength={8000} required/></label>
      <label className="peer-checks"><input name="coaching" type="checkbox"/> Request AI coaching on the written pitch</label>
      <p>Your partner can read the submitted text. Rehearsal audio stays here until you choose to share it.</p><button className="button">Share pitch</button>
    </form>
    {task.pitches.map(p=><section key={p.id}><p>{p.content}</p>
      {p.coaching&&<><h4>AI coaching on written content</h4>{Object.entries(p.coaching).map(([key,value])=>
        <p key={key}><strong>{key.replaceAll("_"," ")}</strong> · {value}</p>)}{p.coaching.practice_question&&<InterviewPractice pitch={p.id} question={p.coaching.practice_question}/>}</>}
    </section>)}
  </article>;
}

function Growth({task,exchange}:{task:Task;exchange:Exchange}) {
  const sections=[
    ["Original project",exchange.my_project.title],
    ["Learning objective",task.brief?.learning_objective],
    ["Human peer feedback",exchange.messages.find(m=>m.id===task.feedback_id)?.body],
    ["AI-generated task",task.brief?.context],
    ["Student-authored work",task.revisions.map((r,i)=>"Version "+(i+1)+"\n"+r.content).join("\n\n")],
    ["Written pitch",task.pitches.at(-1)?.content],
    ["AI written communication coaching",Object.values(task.pitches.at(-1)?.coaching??{}).join("\n")],
    ["Follow-up human feedback",exchange.messages.filter(m=>!m.mine&&["pitch","deliverable"].includes(m.kind)).map(m=>m.body).join("\n")],
  ].filter((row):row is [string,string]=>Boolean(row[1]));
  const [exportError,setExportError]=useState("");
  async function downloadPdf() {
    try {
      setExportError("");
      const response=await fetch("/api/workflow/peer/growth-report",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({exchange_id:exchange.id,task_id:task.id})});
      if (!response.ok) throw new Error();
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement("a");link.href=url;link.download="shift-growth-report.pdf";link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch { setExportError("Could not download this report. Try again."); }
  }
  function download() {
    const url=URL.createObjectURL(new Blob(["SHIFT Professional Growth Report\nUnproctored practice portfolio\n\n",
      sections.map(([title,body])=>title+"\n"+body).join("\n\n")],{type:"text/plain;charset=utf-8"}));
    const link=document.createElement("a");link.href=url;link.download="shift-growth-report.txt";link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <article className="panel"><h3>{task.brief?.title}</h3><p>Unproctored workplace practice portfolio.</p>
    {sections.map(([label,body])=><details key={label}><summary>{label}</summary><p className="whitespace-pre-wrap">{body}</p></details>)}
    <div className="actions"><button className="button" onClick={()=>void downloadPdf()}>Download PDF</button>
      <button className="button button--secondary" onClick={download}>Download text report</button></div>
    {exportError&&<p role="alert">{exportError}</p>}
    <ReportSharing task={task.id} exchange={exchange.id}/>
  </article>;
}

function ExchangeView({id,owner,view,act}:{id:string;owner:string;view:string;act:Act}) {
  const query=useQuery({queryKey:["peer-exchange",owner,id],queryFn:()=>post<Exchange>("peer/exchange",{exchange_id:id}),refetchInterval:20000});
  const [reply,setReply]=useState<Message|null>(null);
  if(query.error)return <section className="notice" role="alert"><p>{query.error.message}</p><div className="actions"><button className="button button--secondary" onClick={()=>void query.refetch()}>Retry exchange</button><Link className="text-link" href="/dashboard?view=exchanges">Back to exchanges</Link></div></section>;
  if(!query.data)return <p role="status">Opening exchange…</p>;
  const e=query.data;
  const scope={exchange_id:id};
  const mine=e.tasks.filter(t=>t.mine);
  const submitted=mine.filter(t=>t.status==="submitted");
  return <div className="peer-flow">
    <div className="activity-identity"><h2>{e.peer_name||"Your student partner"}</h2>
      <p>{e.anonymous?"Anonymous exchange":"Identifiable exchange"}</p></div>
    <nav className="peer-journey" aria-label="Exchange workflow">
      {([["exchanges","Exchange"],["tasks","Apply"],["pitch","Pitch"],["reports","Demonstrate"]] as const).map(([step,label])=>
        <Link key={step} aria-current={step===view?"page":undefined} href={"/dashboard?view="+step+"&exchange="+id}>{label}</Link>)}
    </nav>
    {view==="tasks"?(mine.length?mine.map(t=><Work key={t.id} task={t} scope={scope} act={act} source={e.messages.find(m=>m.id===t.feedback_id)}/>):
      <p>Turn a question or feedback from your partner into a task. <Link className="text-link" href={"/dashboard?view=exchanges&exchange="+id}>Open feedback</Link></p>):
      view==="pitch"?(submitted.length?submitted.map(t=><Pitch key={t.id} task={t} scope={scope} act={act}/>):<p>Submit a work sample before practising your pitch. <Link className="text-link" href={"/dashboard?view=tasks&exchange="+id}>Open practical tasks</Link></p>):
      view==="reports"?(submitted.length?submitted.map(t=><Growth key={t.id} task={t} exchange={e}/>):<p>Your report starts with your submitted work. <Link className="text-link" href={"/dashboard?view=tasks&exchange="+id}>Open practical tasks</Link></p>):
      <>
        <div className="peer-directory"><section className="panel"><p className="eyebrow">Your project</p><h3>{e.my_project.title}</h3>
          {e.my_project.goals&&<p>{e.my_project.goals}</p>}<p>Ask your partner for a different perspective on a decision.</p></section>
        <section className="panel"><p className="eyebrow">Partner project</p><h3>{e.peer_project.title||"Project sharing is off"}</h3>
          <Artefacts kind="exchange" subject={id}/>
          {projectFields.filter(([key])=>e.peer_project[key]).map(([key,label])=><details key={key}>
            <summary>{label}</summary><p className="whitespace-pre-wrap">{e.peer_project[key]}</p></details>)}
        </section>
        </div><section className="panel"><h3>Discussion and peer feedback</h3>
          <p>Be specific and constructive. What assumption or practical decision would you explore?</p>
          {e.messages.map(m=><article key={m.id} className="peer-message">
            <p className="eyebrow">{m.mine?"You":"Human peer"} · {m.kind}{m.parent_id&&" · Reply"}</p>
            {m.parent_id&&<small>In reply to {e.messages.find(item=>item.id===m.parent_id)?.body.slice(0,110)}</small>}
            <p className="whitespace-pre-wrap">{m.body}</p><div className="actions">
              <button className="button button--secondary" onClick={()=>setReply(m)}>Ask or reply</button>
              {!m.mine&&<>
                <button className="button button--secondary" disabled={!!m.useful_at} onClick={()=>void act("useful",{...scope,message_id:m.id})}>
                  {m.useful_at?"Marked useful":"Mark useful"}</button>
                {["feedback","question"].includes(m.kind)&&<button className="button" onClick={()=>void act("task",{...scope,message_id:m.id})}>Turn into a task</button>}
                <details><summary>Report message</summary><form onSubmit={event=>{
                  const f=fields(event);void act("abuse-report",{...scope,message_id:m.id,reason:get(f,"reason")});
                }}><label>Reason<input required name="reason" maxLength={500}/></label><button className="button">Send report</button></form></details>
              </>}
            </div>
          </article>)}
          <form key={reply?.id??"new"} onSubmit={event=>{
            const target=event.currentTarget;const f=fields(event);
            void act("message",{...scope,kind:reply?"reply":get(f,"kind"),body:get(f,"body"),parent_id:reply?.id??null})
              .then(result=>{if(result){target.reset();setReply(null);}});
          }}>
            {reply?<p>Replying <button type="button" onClick={()=>setReply(null)}>Cancel reply</button></p>:
              <label>Message type<select name="kind"><option value="feedback">Project feedback</option><option value="question">Question</option>
                <option value="deliverable">Work sample feedback</option><option value="pitch">Pitch feedback</option></select></label>}
            <label>Your message<textarea name="body" rows={3} maxLength={8000} required/></label>
            <button className="button">Send to partner</button>
          </form>
        </section>
        {e.tasks.filter(t=>!t.mine).map(t=><section key={t.id}><Work task={t} scope={scope} act={act}/>
          {t.pitches.map(p=><details key={p.id}><summary>Partner’s written pitch</summary><p>{p.content}</p></details>)}</section>)}
        <button className="button button--secondary" onClick={()=>{if(window.confirm("Close this exchange for both students?"))void act("connection",{...scope,action:"close"});}}>Withdraw</button>
      </>}
  </div>;
}

export function PeerWorkspace({owner}:{owner:string}) {
  const params=useSearchParams();
  const view=params.get("view")||"overview";
  const id=params.get("exchange");
  const cache=useQueryClient();
  const query=useQuery({queryKey:["peer-overview",owner],queryFn:()=>workflow<Overview>("peer/overview"),refetchInterval:15000});
  const action=useMutation({
    mutationFn:({route,body}:{route:string;body?:object})=>post("peer/"+route,body),
    onSuccess:async()=>{await Promise.all([cache.invalidateQueries({queryKey:["peer-overview",owner]}),
      cache.invalidateQueries({queryKey:["peer-exchange",owner]})]);},
  });
  const saving=useRef(false);
  const act:Act=async(route,body)=>{
    if(saving.current)return null;
    saving.current=true;
    try{return await action.mutateAsync({route,body});}
    catch{return null;}
    finally{saving.current=false;}
  };
  if(query.error)return <div role="alert" className="notice">{query.error.message} <button className="button button--secondary"
    onClick={()=>void query.refetch()}>Retry workspace</button></div>;
  if(!query.data)return <p role="status">Opening your workspace…</p>;
  const data=query.data;
  const active=data.exchanges.filter(e=>e.status==="active");
  return <>
    <header className="app-page-header"><p className="eyebrow">{journey[view]??"Learning workspace"}</p><h1>{stages[view]??stages.overview}</h1></header>
    {action.error&&<p role="alert" className="notice">{action.error.message}</p>}
    {action.isPending&&<p role="status">Working…</p>}{action.isSuccess&&<p role="status">Saved.</p>}
    <fieldset className="peer-pages" disabled={action.isPending}>
      {view==="profile"?<ProfileWizard profile={data.profile} save={payload=>act("profile",payload)}/>:
       view==="projects"?<Projects projects={data.projects} act={act}/>:
       view==="connect"?<Connect owner={owner} data={data} act={act}/>:
       ["exchanges","tasks","pitch","reports"].includes(view)?
         id?<ExchangeView id={id} owner={owner} view={view} act={act}/>:
           active.length?<div className="peer-flow">{active.map((e,i)=><Link key={e.id} className="button button--secondary"
             href={"/dashboard?view="+view+"&exchange="+e.id}>{e.anonymous?"Anonymous exchange ":"Friend exchange "}{i+1}{e.unread>0&&" · "+e.unread+" unread"}</Link>)}</div>:
             <p>No active exchanges yet. <Link href="/dashboard?view=connect">Find a partner</Link></p>:
        <><section className="activity-theatre">
          <div className="activity-conversation"><Character role="mentor" state="welcome"/><div className="activity-dialogue">
            <h2>{data.profile?.display_name?"Welcome, "+data.profile.display_name:"Bring what you know"}</h2>
            <p>Share a project, exchange perspectives, and turn a peer’s feedback into something new you can do.</p>
          </div></div>
          <div className="activity-content"><Link className="button" href={"/dashboard?view="+(!data.profile?"profile":!data.projects.length?"projects":active.length?"exchanges":"connect")}>
            {!data.profile?"Set learning goals":!data.projects.length?"Add a project":active.length?"Open exchanges":"Find a partner"}</Link>
            <p>{data.projects.length} projects · {active.length} active exchanges · {data.exchanges.reduce((sum,item)=>sum+item.unread,0)} unread messages</p>
          </div>
        </section><NextActions owner={owner} exchanges={active}/></>}
    </fieldset>
  </>;
}
