import { ArrowRight, BookOpen, Handshake, Mic, Pencil } from "lucide-react";
import Link from "next/link";
import { Character } from "@/components/character";
import { PublicHeader } from "@/components/public-header";
import { supabaseServer } from "@/lib/supabase";

const stages = [
  ["Bring your project", "Start with work you already know and a capability you want to practise.", BookOpen],
  ["Exchange expertise", "Share perspectives with a student whose skills complement yours.", Handshake],
  ["Apply the feedback", "Turn a real peer question into a practical task and produce your own deliverable.", Pencil],
  ["Explain your work", "Rehearse your pitch and collect feedback for your growth portfolio.", Mic],
] as const;

export default async function Home() {
  const client = await supabaseServer();
  const auth = await client?.auth.getUser();
  const signedIn = Boolean(auth?.data.user);
  return <><PublicHeader signedIn={signedIn} /><main id="main">
    <section className="shell page hero-grid peer-hero">
      <div><p className="eyebrow">Bridge the gap between what you learn and what work demands</p>
        <h1>AI can give you an answer. But can it teach you to work with people?</h1>
        <p>Turn your existing projects into new practical experiences through genuine human perspectives.</p>
        <Link className="button" href={signedIn ? "/dashboard" : "/account?mode=register"}>Start your SHIFT <ArrowRight size={18}/></Link>
      </div>
      <Character role="mentor" state="welcome" />
    </section>
    <section id="how" className="shell page"><h2>Learn through a real exchange</h2><div className="peer-landing-steps">
      {stages.map(([title,body,Icon])=><article className="panel" key={title}><Icon aria-hidden="true"/><h3>{title}</h3><p>{body}</p></article>)}
    </div></section>
  </main></>;
}
