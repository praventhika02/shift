"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

type Profile = {display_name:string; discipline:string; institution:string; year:string; interests:string;
  skills:string[]; offers:string[]; goals:string[]; visibility:string};

const steps=["About you","Skills and interests","What you want to learn","Privacy"];
const suggestions=["Research","Communication","Data analysis","Design","Project planning","Writing","Prototyping","Financial reasoning"];

function SkillChips({label,values,onChange}:{label:string;values:string[];onChange:(values:string[])=>void}) {
  const [text,setText]=useState("");
  const add=(value:string)=>{
    const cleaned=value.trim();
    if(cleaned&&values.length<15&&!values.some(entry=>entry.toLowerCase()===cleaned.toLowerCase())){
      onChange([...values,cleaned]);
    }
    setText("");
  };
  return <div className="peer-skills">
    <label>{label}<input value={text} onChange={event=>setText(event.target.value)} maxLength={160}
      placeholder="Search suggestions or add your own" onKeyDown={event=>{
        if(event.key==="Enter"){event.preventDefault();add(text);}
      }}/></label>
    <div className="actions">
      {text.trim()&&<button type="button" className="button button--secondary" onClick={()=>add(text)}>Add “{text.trim()}”</button>}
      {suggestions.filter(item=>item.toLowerCase().includes(text.toLowerCase())&&!values.includes(item)).slice(0,4)
        .map(item=><button key={item} type="button" className="peer-chip" onClick={()=>add(item)}>+ {item}</button>)}
    </div>
    {values.length>0&&<div className="actions">{values.map(item=><button type="button" className="peer-chip peer-chip--selected"
      key={item} aria-label={"Remove "+item} onClick={()=>onChange(values.filter(value=>value!==item))}>{item} ×</button>)}</div>}
  </div>;
}

export function ProfileWizard({profile,save}:{profile:Profile|null;save:(value:Profile)=>Promise<unknown>}) {
  const [current,setCurrent]=useState(0);
  const [form,setForm]=useState<Profile>(profile??{
    display_name:"",discipline:"",institution:"",year:"",interests:"",skills:[],offers:[],goals:[],visibility:"pseudonym"
  });
  const [saved,setSaved]=useState(false);
  const update=<K extends keyof Profile>(key:K,value:Profile[K])=>setForm(previous=>({...previous,[key]:value}));
  function next(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(current<3){setCurrent(current+1);return;}
    void save(form).then(result=>{if(result)setSaved(true);});
  }
  return <section className="panel peer-onboard">
    <ol aria-label="Profile steps" className="peer-steps">{steps.map((step,index)=>
      <li aria-current={index===current?"step":undefined} key={step}>{step}</li>)}</ol>
    {saved?<div role="status"><h2>Your profile is saved</h2><p>Add a project to give learning partners something specific to discuss.</p>
      <div className="actions"><Link className="button" href="/dashboard?view=projects">Add a project</Link>
      <button className="button button--secondary" onClick={()=>{setSaved(false);setCurrent(0);}}>Edit details</button></div></div>
      :<form onSubmit={next}>
        <h2>{steps[current]}</h2>
        {current===0&&<>
          <p>Give your learning partners a little context.</p>
          <label>Display name<input required maxLength={160} value={form.display_name} onChange={event=>update("display_name",event.target.value)}/></label>
          <label>Discipline<input required maxLength={160} placeholder="Example: Product design" value={form.discipline}
            onChange={event=>update("discipline",event.target.value)}/></label>
          <details><summary>Add education details</summary>
            <label>Institution<input maxLength={160} value={form.institution} onChange={event=>update("institution",event.target.value)}/></label>
            <label>Year of study<input maxLength={80} value={form.year} onChange={event=>update("year",event.target.value)}/></label>
          </details>
        </>}
        {current===1&&<>
          <p>Add strengths and select what you’d be comfortable helping a partner practise.</p>
          <label>Career interests<input maxLength={400} placeholder="Example: Sustainable products or event management"
            value={form.interests} onChange={event=>update("interests",event.target.value)}/></label>
          <SkillChips label="Skills you’ve used" values={form.skills} onChange={values=>update("skills",values)}/>
          <SkillChips label="Skills you can share" values={form.offers} onChange={values=>update("offers",values)}/>
        </>}
        {current===2&&<>
          <p>These goals help SHIFT suggest complementary learning partners.</p>
          <SkillChips label="Skills you want to practise" values={form.goals} onChange={values=>update("goals",values)}/>
        </>}
        {current===3&&<>
          <p>Anonymous matches keep your identity private. You can choose how you appear in friend exchanges.</p>
          <label>Display identity<select value={form.visibility} onChange={event=>update("visibility",event.target.value)}>
            <option value="pseudonym">Use a pseudonym</option><option value="name">Use my display name</option>
          </select></label>
          <p>Identifiable discovery is a separate opt-in in Connections. It is off for new profiles.</p>
        </>}
        <div className="actions">
          {current>0&&<button type="button" className="button button--secondary" onClick={()=>setCurrent(current-1)}>Back</button>}
          <button className="button">{current===3?"Save profile":"Continue"}</button>
        </div>
      </form>}
  </section>;
}
