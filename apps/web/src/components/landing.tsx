"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, Check, Compass, FileStack, ScanLine, Search, Sparkles, Target } from "lucide-react";
import { motion, useInView, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { useRef } from "react";
import { Character } from "./character";
import { WorkplacePreview } from "./workplace-preview";

const stages = [
  { name: "Discover", description: "Understand what your future role expects from you.", phrase: "Find where you belong.", role: "mentor", icons: [Compass, Search, FileStack] },
  { name: "Experience", description: "Work alongside AI and make decisions that matter.", phrase: "Think beyond the classroom.", role: "colleague", icons: [FileStack, ScanLine, Check] },
  { name: "Demonstrate", description: "Create a work sample and showcase your judgement.", phrase: "Show what you’re capable of.", role: "supervisor", icons: [FileStack, Check, Sparkles] },
] as const;

function StageScene({ stage, index }: { stage: typeof stages[number]; index: number }) {
  const { name, description, phrase, role, icons } = stage;
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { amount: .25 });
  const reduced = useReducedMotion();
  return <motion.article ref={ref} className={`stage-card stage-card--${role}`} data-playing={inView}
    initial={reduced ? false : { y: 16 }} whileInView={{ y: 0 }} viewport={{ once: true }}
    whileHover={reduced ? undefined : { y: -4 }} transition={{ delay: reduced ? 0 : index * .07 }}>
    <p className="eyebrow">Step 0{index + 1}</p>
    <div className="stage-scene" aria-hidden="true">
      <div className="stage-halo" /><div className="stage-drift"><Character role={role} /></div>
      {icons.map((Icon, i) => <span key={i} className={`scene-object scene-object--${i}`}><Icon size={21} /></span>)}
    </div>
    <h3>{name}</h3><p>{description}</p><p className="stage-phrase">{phrase}</p>
  </motion.article>;
}

export function Landing({ start }: { start: string }) {
  const reduced = useReducedMotion();
  const hero = useRef<HTMLElement>(null);
  const visible = useInView(hero);
  const dx = useMotionValue(0);
  const dy = useMotionValue(0);
  const x = useSpring(dx, { stiffness: 75, damping: 19 });
  const y = useSpring(dy, { stiffness: 75, damping: 19 });
  const rise = (delay: number) => ({ initial: reduced ? false as const : { y: 13 }, animate: { y: 0 }, transition: { duration: .65, delay: reduced ? 0 : delay } });
  return <main id="main">
    <section ref={hero} className="hero" data-playing={visible}>
      <div className="shell hero-grid">
        <div className="hero-copy">
          <p className="eyebrow"><Sparkles size={15} aria-hidden="true" /> Work is changing. Be ready for the shift.</p>
          <motion.h1 {...rise(0)}>Meet your future <em>workplace.</em></motion.h1>
          <motion.p {...rise(.12)} className="hero-description">Turn your coursework into realistic workplace challenges. Work alongside AI, question its output, and show how you think.</motion.p>
          <motion.div {...rise(.24)} className="actions"><Link className="button" href={start}>Start your shift <ArrowRight size={18} /></Link>
            <a className="button button--secondary" href="#how">See how it works <ArrowDown size={16} /></a></motion.div>
        </div>
        <motion.div className="hero-scene" aria-hidden="true" style={reduced ? undefined : { x, y }}
          onPointerMove={(event) => {
            if (reduced || event.pointerType !== "mouse") return;
            const rect = event.currentTarget.getBoundingClientRect();
            dx.set((event.clientX - rect.left - rect.width / 2) * .035);
            dy.set((event.clientY - rect.top - rect.height / 2) * .024);
          }} onPointerLeave={() => { dx.set(0); dy.set(0); }}>
          <div className="scene-orbit"/><span className="scene-star">✦</span>
          <Image className="hero-portrait" src="/shift-mentor.webp" width={760} height={695} alt="" preload unoptimized />
          <div className="scene-note scene-note--work"><Target size={19} /> Workplace brief</div>
          <div className="scene-note scene-note--source"><FileStack size={19} /> Your coursework</div>
        </motion.div>
      </div>
    </section>
    <section className="shell editorial" id="how">
      <div className="editorial-intro"><p className="eyebrow">The experience</p><h2>Turn what you know into what you can do.</h2>
        <p>Entry-level work is changing as AI takes on parts of everyday tasks. Practise applying what you’ve studied, checking an AI draft and explaining your decisions.</p></div>
      <div className="stage-grid">{stages.map((stage, index) => <StageScene key={stage.role} stage={stage} index={index} />)}</div>
      <div className="stage-cta"><Link className="button" href={start}>Begin your SHIFT <ArrowRight size={18} /></Link></div>
    </section>
    <WorkplacePreview start={start} />
    <section className="shell final-cta"><h2>Start your shift.</h2><p>Explore a role, apply what you’ve learned and leave with a work sample you can revisit.</p><Link className="button" href={start}>Start your shift <ArrowRight size={18}/></Link></section>
    <footer className="shell site-footer"><Link className="wordmark" href="/">shift<span>.</span></Link><p>SHIFT is a prototype for simulated workplace practice. Your submissions are stored in your account and relevant content is processed by AI to generate tasks and feedback. Use coursework you have permission to share.</p><Link href="/status">System status</Link></footer>
  </main>;
}
