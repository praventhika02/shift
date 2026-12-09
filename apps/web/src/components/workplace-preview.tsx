"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, FileText, RotateCcw, ScanLine } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useRef, useState } from "react";
import { Character } from "./character";

const claims = [
  { text: "The new product achieved a 60% preference rate among survey respondents.", revise: false,
    evidence: "36 of 60 respondents preferred the new product. That is 60% of the surveyed group." },
  { text: "The results confirm strong demand across Singapore.", revise: true,
    evidence: "All 60 respondents came from one polytechnic campus. A broader sample would help establish whether demand extends beyond that campus." },
  { text: "We recommend proceeding immediately with the $20,000 nationwide launch.", revise: true,
    evidence: "The campus survey supports further testing. Run a small pilot or validate demand with a broader sample before committing the nationwide budget." },
] as const;

type Decision = "approve" | "revise";
const stages = ["Arrival", "Manager’s brief", "Your AI colleague", "Survey evidence", "Review recommendations", "Ready to send", "Manager’s feedback"] as const;
const scripts = [
  { role: "supervisor", title: "Welcome to your first day", line: "You’re our junior business analyst today. We have a launch decision to make, and I’d like your eyes on the recommendation.", action: "Meet your manager" },
  { role: "supervisor", title: "Before we commit the budget", line: "Review the product launch recommendation and decide which claims are safe to share. I need your judgement before I sign off on the launch budget.", action: "Meet your AI colleague" },
  { role: "colleague", title: "A draft is ready for you", line: "Hey! I’ve prepared our product launch recommendation. The manager needs your approval before we proceed. I’ll show you the survey first.", action: "Open the survey" },
] as const;

function SurveyEvidence() {
  return <div className="story-evidence">
    <div className="survey"><svg aria-hidden="true" viewBox="0 0 100 100" className="survey-chart">
      <circle cx="50" cy="50" r="38" fill="none" stroke="#f4a985" strokeWidth="11" />
      <circle cx="50" cy="50" r="38" fill="none" stroke="#baf3d8" strokeWidth="11" pathLength="1" strokeDasharray=".6 .4" transform="rotate(-90 50 50)" />
      <text x="50" y="49" textAnchor="middle">60</text><text x="50" y="63" textAnchor="middle" className="survey-caption">responses</text>
    </svg>
      <ul><li><span className="survey-dot" />36 preferred the new product</li><li><span className="survey-dot survey-dot--peach" />24 preferred the existing product</li></ul></div>
    <dl className="desk-facts"><dt>Research scope</dt><dd>One polytechnic campus</dd><dt>Proposed launch budget</dt><dd>$20,000 nationwide</dd></dl>
  </div>;
}

export function WorkplacePreview({ start }: { start: string }) {
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState(0);
  const [decisions, setDecisions] = useState<Partial<Record<number, Decision>>>({});
  const [confidence, setConfidence] = useState(70);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const reduced = useReducedMotion();
  const reviewed = Object.keys(decisions).length;
  const detected = claims.filter((claim, i) => claim.revise && decisions[i] === "revise").length;
  const falseAlarms = claims.filter((claim, i) => !claim.revise && decisions[i] === "revise").length;
  const script = scripts[step];

  function openScene(next: number) {
    setStep(next);
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }

  function replay() {
    setDecisions({}); setConfidence(70); setSelected(0); setEvidenceOpen(false); openScene(0);
  }

  return <section className="shell preview-section" aria-labelledby="preview-title">
    <div className="editorial-intro">
      <p className="eyebrow">Interactive preview · Fictional scenario</p>
      <h2 id="preview-title">Your first day starts here.</h2>
      <p>Your AI colleague has finished a task. Your manager is waiting. What happens next is up to you.</p>
    </div>
    <div className="preview-workspace story">
      <header className="preview-header"><span className="wordmark">shift<span>.</span></span><span>Junior Business Analyst</span><span className="preview-day">Day 01</span></header>
      <div className="story-progress" aria-label={`Scene ${step + 1} of ${stages.length}: ${stages[step]}`}>
        {stages.map((name, index) => <span aria-hidden="true" data-done={index <= step} key={name} />)}
      </div>
      <motion.div className="preview-body" key={step} initial={reduced ? false : { opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduced ? 0 : .24 }}>
        {script ? <div className="story-scene">
          <div className="story-portrait"><Character role={script.role} state={step === 0 ? "welcome" : "presenting"} /></div>
          <div><p className="eyebrow">{stages[step]}</p><h3 ref={heading} tabIndex={-1}>{script.title}</h3>
            <p className="speech-bubble">{script.line}</p>
            <div className="actions story-actions">
              {step > 0 && <button className="button button--secondary" onClick={() => openScene(step - 1)}><ArrowLeft size={16} /> Back</button>}
              <button className="button" onClick={() => openScene(step + 1)}>{script.action} <ArrowRight size={16} /></button>
            </div></div>
        </div> : step === 3 ? <>
          <h3 ref={heading} tabIndex={-1}>What the survey found</h3>
          <p>Use the response counts, who took part and the proposed budget to check what the draft recommends.</p>
          <SurveyEvidence />
          <div className="actions story-actions"><button className="button button--secondary" onClick={() => openScene(2)}>Back</button>
            <button className="button" onClick={() => openScene(4)}>Review recommendations <ArrowRight size={16} /></button></div>
        </> : step === 4 ? <>
          <h3 ref={heading} tabIndex={-1}>Review the recommendation</h3>
          <p>Can the manager rely on this statement given the survey evidence?</p>
          <div className="story-workbench">
            <div>
              <nav className="view-switch" aria-label="Recommendations">
                {claims.map((claim, index) => <button key={claim.text} aria-current={selected === index ? "step" : undefined}
                  onClick={() => setSelected(index)} aria-label={`Recommendation ${index + 1}`}>
                  {index + 1}{decisions[index] && <Check size={15} aria-hidden="true" />}</button>)}
              </nav>
              <motion.article className="story-document" key={selected} initial={reduced ? false : { opacity: 0, x: 5 }} animate={{ opacity: 1, x: 0 }}>
                <p className="eyebrow"><FileText size={16} /> AI draft · {selected + 1} of {claims.length}</p>
                <blockquote>{claims[selected].text}</blockquote>
                <div className="actions" role="group" aria-label={`Decision for recommendation ${selected + 1}`}>
                  <button className="button button--secondary" aria-pressed={decisions[selected] === "approve"}
                    onClick={() => setDecisions({ ...decisions, [selected]: "approve" })}>Approve</button>
                  <button className="button button--secondary" aria-pressed={decisions[selected] === "revise"}
                    onClick={() => setDecisions({ ...decisions, [selected]: "revise" })}>Request revision</button>
                </div>
              </motion.article>
              <p className="story-count" role="status">{reviewed} of 3 recommendations reviewed</p>
            </div>
            <details className="story-drawer" open={evidenceOpen} onToggle={(event) => setEvidenceOpen(event.currentTarget.open)}>
              <summary><ScanLine size={17} /> Open survey evidence</summary><SurveyEvidence />
            </details>
          </div>
          <div className="actions story-actions">
            <button className="button button--secondary" onClick={() => selected ? setSelected(selected - 1) : openScene(3)}>Back</button>
            {selected < 2 && <button className="button button--secondary" onClick={() => setSelected(selected + 1)}>Next recommendation</button>}
            <button className="button" disabled={reviewed !== 3} onClick={() => openScene(5)}>Continue to confidence <ArrowRight size={16} /></button>
          </div>
        </> : step === 5 ? <>
          <h3 ref={heading} tabIndex={-1}>How confident are you?</h3>
          <p>Think about how much the survey supports your decisions before you send them to your manager.</p>
          <div className="story-confidence"><label htmlFor="preview-confidence">Overall confidence</label>
            <output aria-hidden="true">{confidence}%</output>
            <input id="preview-confidence" type="range" min="0" max="100" value={confidence} aria-valuetext={`${confidence}%`}
              onChange={(event) => setConfidence(event.currentTarget.valueAsNumber)} /></div>
          <div className="actions story-actions"><button className="button button--secondary" onClick={() => openScene(4)}>Back to decisions</button>
            <button className="button" onClick={() => openScene(6)}>Send review to manager <ArrowRight size={16} /></button></div>
        </> : <>
          <h3 ref={heading} tabIndex={-1}>Manager’s feedback</h3>
          <div className="preview-message"><Character role="supervisor" state={detected === 2 && falseAlarms === 0 ? "completed" : "reviewing"} />
            <p>{detected === 2 ? "You caught both recommendations that went beyond the survey. Here’s how each decision compares with the evidence."
              : `You caught ${detected} of the two overreaching recommendations. Here’s what I’d check before signing off.`}</p></div>
          <ol className="preview-explanations">{claims.map((claim, i) => {
            const expected = claim.revise ? "revise" : "approve";
            return <motion.li key={claim.text} initial={reduced ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduced ? 0 : i * .08 }}>
              <strong>{decisions[i] === expected ? "Well judged" : "Revisit this decision"} · {i + 1}</strong>
              <p>{claim.text}</p><p>Your decision: {decisions[i] === "approve" ? "Approve" : "Request revision"}. {claim.evidence}</p>
            </motion.li>;
          })}</ol>
          <details className="story-drawer preview-result"><summary>Review details</summary>
            <dl className="metric-grid">{[["Mistakes detected", detected], ["Mistakes missed", 2 - detected], ["False alarms", falseAlarms],
              ["Correct acceptances", 1 - falseAlarms], ["Self-reported confidence", `${confidence}%`]].map(([name, value]) =>
              <div key={name}><dt>{name}</dt><dd><strong>{value}</strong></dd></div>)}</dl></details>
          <p>In the full experience, SHIFT uses your coursework and chosen job posting to generate a personalised workplace challenge.</p>
          <div className="actions story-actions"><button className="button button--secondary" onClick={replay}><RotateCcw size={16} /> Replay experience</button>
            <Link className="button" href={start}>Start your personalised SHIFT <ArrowRight size={16} /></Link></div>
        </>}
      </motion.div>
    </div>
  </section>;
}
