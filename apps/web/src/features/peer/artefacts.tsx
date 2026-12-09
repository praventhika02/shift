"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { post, workflow } from "@/features/workflow/client";

type Item = { id:string; name:string; media:string; mine:boolean; shared:boolean; has_text:boolean; speech?:{text:string;structure:string;next_step:string;duration_seconds:number;transcript_word_count:number;estimated_words_per_minute:number} };

export async function saveArtefact(kind:"project"|"task", subject:string, file:Blob, name:string, shared:boolean) {
  const params=new URLSearchParams({name,shared:String(shared),consent:String(shared)});
  await workflow("peer/upload/"+kind+"/"+subject+"?"+params,{method:"POST",body:file,
    headers:{"Content-Type":file.type||"application/octet-stream"}});
}

export function Artefacts({kind,subject,editable=false}:{kind:"project"|"task"|"exchange";subject:string;editable?:boolean}) {
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [open,setOpen]=useState<Record<string,string>>({});
  const items=useQuery({queryKey:["peer-files",kind,subject],queryFn:()=>post<{items:Item[]}>("peer/asset-list",{kind,subject})});
  async function run(action:()=>Promise<unknown>) {
    setBusy(true);setError("");
    try {await action();await items.refetch();} catch(cause) {
      setError(cause instanceof Error?cause.message:"Could not access the file.");
    } finally {setBusy(false);}
  }
  return <details className="work-accordion"><summary>Project files and recordings</summary>
    {editable&&kind!=="exchange"&&<form onSubmit={event=>{
      event.preventDefault();const form=event.currentTarget;const data=new FormData(form);const file=data.get("file");
      if(file instanceof File&&file.size)void run(async()=>{
        await saveArtefact(kind,subject,file,file.name,data.has("share"));form.reset();
      });
    }}>
      <label>Add an artefact<input name="file" type="file" accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webm,.ogg,.wav" required/></label>
      <label className="peer-checks"><input name="share" type="checkbox"/> I have permission and want my partner to see this file</label>
      <button className="button button--secondary" disabled={busy}>{busy?"Uploading…":"Upload file"}</button>
    </form>}
    {items.error&&<p role="alert">{items.error.message}</p>}
    {error&&<p role="alert">{error}</p>}
    {items.data?.items.map(item=><div key={item.id} className="peer-message">
      <p>{item.name}{item.mine&&(item.shared?" · Shared":" · Private")}{item.has_text&&" · Text extracted"}</p>
      <div className="actions">
        <button className="button button--secondary" disabled={busy} onClick={()=>void run(async()=>{
          const {url}=await post<{url:string}>("peer/asset-link",{id:item.id});
          setOpen(previous=>({...previous,[item.id]:url}));
        })}>Open {item.media.startsWith("audio/")?"recording":"file"}</button>
        {item.mine&&item.media==="audio/wav"&&!item.speech&&<button type="button" className="button button--secondary" disabled={busy} onClick={()=>{
          if (window.confirm("Send this recording to Gemini for transcription and communication coaching?")) void run(()=>post("peer/transcribe",{id:item.id,consent:true}));
        }}>Transcribe and coach</button>}
        {item.mine&&<><button className="button button--secondary" disabled={busy} onClick={()=>{
          if(!item.shared&&!window.confirm("Confirm that you have permission to share this file with your partner."))return;
          void run(()=>post("peer/asset-visibility",{id:item.id,shared:!item.shared,consent:!item.shared}));
        }}>{item.shared?"Stop sharing":"Share file"}</button>
          <button className="button button--secondary" disabled={busy} onClick={()=>{
            if(window.confirm("Permanently delete this file?"))void run(()=>post("peer/asset-delete",{id:item.id}));
          }}>Delete file</button></>}
      </div>
      {item.speech&&<details><summary>AI transcript and coaching</summary><p>{item.speech.text}</p>
        <p>{item.speech.duration_seconds}s · {item.speech.transcript_word_count} transcript words · approximately {item.speech.estimated_words_per_minute} words/min</p>
        <p>{item.speech.structure}</p><p>{item.speech.next_step}</p></details>}
      {open[item.id]&&(item.media.startsWith("audio/")?<audio src={open[item.id]} controls aria-label={item.name}/>:
        <a href={open[item.id]} target="_blank" rel="noreferrer">Download private file</a>)}
    </div>)}
    {items.data?.items.length===0&&<p>No files shared here yet.</p>}
  </details>;
}
