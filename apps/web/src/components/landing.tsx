"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, FileStack, ScanText, Sparkles, Target } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { Character } from "./character";

const stages = [
  { name: "Discover", description: "Explore a real job posting and find where your academic work connects.", icon: ScanText, role: "mentor" },
  { name: "Experience", description: "Take on a workplace brief and review an AI colleague’s draft using your own evidence.", icon: FileStack, role: "colleague" },
  { name: "Demonstrate", description: "Submit your own work and handover, then revisit your decisions in an evidence-linked report.", icon: Target, role: "supervisor" },
] as const;

export function Landing({ signedIn }: { signedIn: boolean }) {
  const [answer, setAnswer] = useState<"accept" | "question">();
  const reduced = useReducedMotion();
  const start = signedIn ? "/dashboard" : "/account?mode=register";
  return <main id="main">
    <section className="hero">
      <div className="shell hero-grid">
        <motion.div initial={reduced ? false : { y: 12 }} animate={{ y: 0 }} className="hero-copy">
          <p className="eyebrow"><Sparkles size={15} aria-hidden="true" /> Work is changing. Be ready for the shift.</p>
          <h1>Meet your future <em>workplace.</em></h1>
          <p className="hero-description">Turn your coursework into realistic workplace challenges. Work alongside AI, question its output, and show how you think.</p>
          <div className="actions"><Link className="button" href={start}>Start your shift <ArrowRight size={18} /></Link>
            <a className="button button--secondary" href="#how">See how it works <ArrowDown size={16} /></a></div>
        </motion.div>
        <motion.div className="hero-scene" aria-hidden="true" initial={reduced ? false : { scale: .98 }} animate={{ scale: 1 }} whileHover={reduced ? undefined : { y: -5 }} transition={{ type: "spring", stiffness: 125 }}>
          <div className="scene-orbit"/><span className="scene-star">✦</span>
          <Image className="hero-portrait" src="/shift-mentor.webp" width={760} height={695} sizes="(max-width: 760px) 85vw, 530px" alt="" preload unoptimized />
          <div className="scene-note scene-note--work"><Target size={19} /> Workplace brief</div>
          <div className="scene-note scene-note--source"><FileStack size={19} /> Your coursework</div>
        </motion.div>
      </div>
    </section>
    <section className="shell editorial" id="how">
      <div className="editorial-intro"><p className="eyebrow">The experience</p><h2>Turn what you know into what you can do.</h2>
        <p>Entry-level work is changing as AI takes on parts of everyday tasks. A qualification shows what you’ve studied. SHIFT gives you a place to practise how you’d apply it, check an AI draft and explain your decisions.</p></div>
      <div className="stage-grid">{stages.map(({ name, description, icon: Icon, role }, index) =>
        <motion.article className="stage-card" key={name} initial={reduced ? false : { opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: reduced ? 0 : index * .08 }}>
          <Icon aria-hidden="true" size={22}/><Character role={role}/>
          <h3>{name}</h3><p>{description}</p><Link className="text-link" href={start}>Start {name.toLowerCase()}</Link>
        </motion.article>)}</div>
    </section>
    <section className="shell demo" aria-labelledby="preview-title">
      <div className="demo-character"><Character role="colleague" state={answer ? "completed" : "presenting"}/></div>
      <div><p className="eyebrow">Illustrative demo</p><h2 id="preview-title">Would you sign off on this?</h2>
        <blockquote>“Everyone preferred option A.”</blockquote>
        <p>Source evidence: 12 out of 20 survey respondents chose option A.</p>
        <div className="actions"><button className="button button--secondary" aria-pressed={answer === "accept"} onClick={() => setAnswer("accept")}>Accept the claim</button>
          <button className="button" aria-pressed={answer === "question"} onClick={() => setAnswer("question")}>Question the claim</button></div>
        <p role="status" className="demo-feedback">{answer === "accept" ? "Recheck the denominator. Eight respondents did not choose A." : answer === "question" ? "Good check. A majority chose A. The evidence supports 12 out of 20, or 60%." : ""}</p>
      </div>
    </section>
    <section className="shell final-cta"><h2>Start your shift.</h2><p>Explore a role, apply what you’ve learned and leave with a work sample you can revisit.</p><Link className="button" href={start}>Start your shift <ArrowRight size={18}/></Link></section>
    <footer className="shell site-footer"><Link className="wordmark" href="/">shift<span>.</span></Link><p>SHIFT is a prototype for simulated workplace practice. Your submissions are stored in your account and relevant content is processed by AI to generate tasks and feedback. Use coursework you have permission to share.</p><Link href="/status">System status</Link></footer>
  </main>;
}
