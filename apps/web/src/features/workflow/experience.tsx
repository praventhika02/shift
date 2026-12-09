"use client";

import Link from "next/link";
import { Evidence as SourceEvidence } from "./insights";
import { Character } from "@/components/character";
import { PitchRehearsal } from "./pitch-rehearsal";
import { JourneyProgress } from "./journey-progress";
import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import { post, workflow, type Brief, type Citation, type Statement } from "./client";

type Decision = {
  statement_id: string; action: "accept" | "modify" | "reject";
  reasoning: string; confidence: number; correction: string | null;
};
type Experience = {
  id: string; state: string; role: string; brief: Brief; coursework_title: string;
  evidence: { id: string; location: string; text: string }[];
  decisions: Decision[]; review_submitted: boolean; handover_submitted: boolean;
  deliverable: string | null; handover: string | null; handover_followup?: string | null;
};
type Judgment = {
  statement_id: string; mistaken: boolean; flagged: boolean; decision_correct: boolean; confidence: number;
};
type ReviewCoaching = {
  metrics: Report["metrics"];
  items: { statement_id: string; statement: string; decision: Decision; judgment: Judgment;
    consequence: string; reasoning_anchor?: boolean | null; next_action: string; evidence: Citation[] }[];
};
type Coaching = {
  statements: { statement_id: string; explanation_quality: string; correction_quality: string;
    feedback: string; evidence: Citation[] }[];
  independent_reasoning: string;
  deliverable: Record<string, string | Citation[]>;
  handover: Record<string, string | Citation[]>;
  improvements: string[];
  practice: string[];
};
type Report = {
  experience: Experience;
  draft: Statement[];
  initial_reasoning: Record<string, string | number>;
  metrics: { mistakes: number; detected: number; missed: number; false_alarms: number;
    correct_accepted: number; detection_rate: number | null; false_alarm_rate: number | null;
    mean_confidence: number | null; accuracy: number | null; judgments: Judgment[] };
  feedback: Coaching;
};

function Evidence({ evidence }: { evidence: Citation[] }) {
  return evidence.length > 0 && <ul>{evidence.map((item, i) => (
    <li key={i}>{item.quote}</li>
  ))}</ul>;
}

const label = (value: string) => value.replaceAll("_", " ");
const fields = [
  ["understanding", "What is the task?"], ["approach", "What approach would you take?"],
  ["evidence", "What evidence is relevant?"], ["risks", "What risks or limitations do you see?"],
] as const;

const decisionSchema = z.object({
  action: z.enum(["accept", "modify", "reject"]),
  reasoning: z.string().trim().min(1).max(2500),
  confidence: z.number().int().min(0).max(100),
  correction: z.string().trim().max(2500).optional(),
}).refine((value) => value.action !== "modify" || Boolean(value.correction),
  { message: "Enter a corrected statement.", path: ["correction"] });

function DecisionForm({ statement, saved, submit }: {
  statement: Statement; saved?: Decision; submit: (data: Decision) => void;
}) {
  const { register, control, handleSubmit, formState: { errors } } = useForm<z.infer<typeof decisionSchema>>({
    resolver: zodResolver(decisionSchema),
    defaultValues: saved ? { ...saved, correction: saved.correction ?? "" } : undefined,
  });
  const action = useWatch({ control, name: "action" });
  return (
    <form className="editor-panel decision-card" onSubmit={handleSubmit((data) => submit({
      statement_id: statement.id, ...data, correction: data.action === "modify" ? data.correction ?? null : null,
    }))}>
      <div className="draft-sheet">
        <p className="eyebrow">AI colleague’s draft</p><h3>{statement.section}</h3>
        <blockquote>{statement.text}</blockquote>
        <SourceEvidence citations={statement.evidence} />
      </div>
      <label>Decision<select aria-label="Decision" required {...register("action")}>
        <option value="">Choose a decision</option><option value="accept">Accept</option>
        <option value="modify">Modify</option><option value="reject">Reject</option>
      </select></label>
      <label>Reasoning <span className="input-hint">Explain what supports your decision, or what the draft overlooks.</span>
        <textarea aria-label="Reasoning" required maxLength={2500} {...register("reasoning")} /></label>
      {action === "modify" && <label>Corrected statement<textarea required maxLength={2500}
        {...register("correction")} /></label>}
      <label>Confidence (0–100)<input type="number" min="0" max="100"
        required {...register("confidence", { valueAsNumber: true })} /></label>
      {Object.values(errors).some(Boolean) && <p role="alert">
        Check the decision, written fields, and confidence before saving.
      </p>}
      <button className="button">Save decision</button>
      {saved && <p>Decision saved</p>}
    </form>
  );
}

const FOLLOWUP_HEADING = "\n\n## Supervisor follow-up response\n";

function TextSubmission({ title, saved, limit, submit, followup, criteria = [] }: {
  title: string; saved: string | null; limit: number; followup?: string | null; criteria?: string[];
  submit: (content: string, final: boolean) => void;
}) {
  const schema = z.object({ content: z.string().trim().min(1).max(limit), answer: z.string().trim().max(2000) });
  const marker = followup ? saved?.lastIndexOf(FOLLOWUP_HEADING) ?? -1 : -1;
  const [answerError, setAnswerError] = useState("");
  const [defending, setDefending] = useState(marker >= 0);
  const [section, setSection] = useState(0);
  const headings = criteria.map((criterion) => "## " + criterion);
  const [sections, setSections] = useState(() => headings.map((heading, index) => {
    const start = saved?.indexOf(heading) ?? -1;
    if (!saved || start < 0) return index === 0 ? saved ?? "" : "";
    const end = headings[index + 1] ? saved.indexOf(headings[index + 1], start + heading.length) : -1;
    return saved.slice(start + heading.length, end < 0 ? undefined : end).trim();
  }));
  const { register, handleSubmit, setValue, formState: { errors } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema), defaultValues: {
      content: marker < 0 ? saved ?? "" : saved?.slice(0, marker) ?? "",
      answer: marker < 0 ? "" : saved?.slice(marker + FOLLOWUP_HEADING.length) ?? "",
    },
  });
  const contentField = register("content");
  function updateSection(value: string) {
    const updated = sections.map((part, index) => index === section ? value : part);
    setSections(updated);
    setValue("content", headings.map((heading, index) => heading + "\n" + updated[index]).join("\n\n"),
      { shouldDirty: true });
  }
  return <form onSubmit={handleSubmit(({ content, answer }, event) => {
    const button = (event?.nativeEvent as SubmitEvent | undefined)?.submitter;
    const final = button instanceof HTMLButtonElement && button.value === "submit";
    if (followup && final && !defending) {
      setDefending(true);
      setAnswerError("");
      submit(content, false);
      return;
    }
    if (followup && final && !answer) {
      setAnswerError("Answer the supervisor’s follow-up before submitting.");
      return;
    }
    if (final && headings.length && sections.some(item => !item.trim())) {
      setAnswerError("Add your own response to each section before submitting.");
      return;
    }
    const written = answer ? content + FOLLOWUP_HEADING + answer : content;
    if (written.length > limit) {
      setAnswerError("Shorten your combined response to " + limit.toLocaleString() + " characters.");
      return;
    }
    setAnswerError("");
    submit(written, final);
  })}>
    {headings.length > 0 && <div className="work-sample-sections">
      <div className="view-switch" role="group" aria-label="Work sample sections">{criteria.map((criterion, index) =>
        <button type="button" key={index} aria-label={criterion} aria-pressed={index === section} onClick={() => setSection(index)}>
          {index + 1}{sections[index].trim() && " ✓"}
        </button>)}</div>
      <label>{criteria[section]}<textarea aria-label={title} rows={5} value={sections[section]}
        maxLength={limit} onChange={(event) => updateSection(event.target.value)} /></label>
    </div>}
    {headings.length ? <input type="hidden" {...contentField} /> :
      <label hidden={Boolean(followup && defending)}>{title}
        <textarea rows={5} maxLength={limit} {...contentField} />
      </label>}
    {followup && defending && <div className="pitch-followup"><h3>Supervisor follow-up</h3>
      <p>{followup}</p><label>Your follow-up response<textarea rows={4} maxLength={2000} {...register("answer")} /></label>
    </div>}
    {(answerError || errors.answer) && <p role="alert">{answerError || "Use at most 2,000 characters for the follow-up."}</p>}
    {errors.content && <p role="alert">Enter your work within {limit.toLocaleString()} characters.</p>}
    <div className="actions">
      {followup && defending && <button type="button" className="button button--secondary" onClick={() => setDefending(false)}>Back to your pitch</button>}
      <button className="button button--secondary" value="save">Save draft</button>
      <button className="button" value="submit">{followup && !defending ? "Present to supervisor" : "Submit final version"}</button>
    </div>
  </form>;
}

function Results({ report }: { report: Report }) {
  const { experience, metrics, feedback } = report;
  const rate = (value: number | null) => value === null ? "Not applicable" : `${(value * 100).toFixed(1)}%`;
  function download() {
    const reportContent = document.getElementById("report-content");
    if (!reportContent) return;
    // Export all sections regardless of which details the student expanded.
    const complete = reportContent.cloneNode(true) as HTMLElement;
    complete.removeAttribute("id");
    complete.setAttribute("aria-hidden", "true");
    complete.classList.add("report-export");
    complete.querySelectorAll("details").forEach((item) => { item.open = true; });
    document.body.append(complete);
    const lines = complete.innerText;
    complete.remove();
    const url = URL.createObjectURL(new Blob([lines], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "shift-workplace-experience.txt";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="report">
    <button className="button" onClick={download}>Download readable report (.txt)</button>
    <article id="report-content">
      <h2>Workplace experience report</h2>
      <p>Evidence and formative coaching from a simulated, unproctored workplace exercise.</p>
      <p>Role · {experience.role}</p><p>Task · {experience.brief.objective}</p>
      <p>Coursework · {experience.coursework_title}</p>
      <details className="work-accordion"><summary>Your professional work sample</summary><p className="whitespace-pre-wrap">{experience.deliverable}</p></details>
      <details className="work-accordion"><summary>Written handover</summary><p className="whitespace-pre-wrap">{experience.handover}</p></details>
      <details className="work-accordion"><summary>Measured review outcomes</summary>
      <div className="metric-grid">{([
        ["Verified mistakes", metrics.mistakes], ["Detected", metrics.detected], ["Missed", metrics.missed],
        ["False alarms", metrics.false_alarms], ["Correct acceptances", metrics.correct_accepted],
      ] as const).map(([name, value]) => <div key={name}><strong>{value}</strong>{name}</div>)}</div>
      <p>Detection rate {rate(metrics.detection_rate)} · False-alarm rate {rate(metrics.false_alarm_rate)}</p>
      <p>Mean self-reported confidence {metrics.mean_confidence === null ? "Not applicable" : `${metrics.mean_confidence.toFixed(1)} / 100`}
        {" "}· Agreement with the verified key {rate(metrics.accuracy)}</p>
      </details>
      <h3>Model-assisted coaching</h3>
      <details className="work-accordion"><summary>Independent reasoning</summary>
        {Object.entries(report.initial_reasoning).map(([key, value]) => <p key={key}>{label(key)} · {value}</p>)}
        <p>{feedback.independent_reasoning}</p>
      </details>
      <details className="work-accordion"><summary>Statement feedback and source evidence</summary>
      {report.draft.map((statement) => {
        const judgment = metrics.judgments.find((value) => value.statement_id === statement.id);
        const decision = experience.decisions.find((value) => value.statement_id === statement.id);
        const notes = feedback.statements.find((value) => value.statement_id === statement.id);
        const confidence = judgment?.confidence ?? decision?.confidence;
        return <section className="decision-card editor-panel" key={statement.id}>
          <h3>{statement.section}</h3><p>{statement.text}</p>
          <p>{judgment ? judgment.mistaken ? "Verified mistake" : "Supported statement" : "Review decision"}
            {decision && ` · ${decision.action}`}
            {confidence !== undefined && ` · Confidence ${confidence}/100`}</p>
          <p>{decision?.reasoning}</p>{decision?.correction && <p>Correction · {decision.correction}</p>}
          {notes && <>
            <p>Explanation {label(notes.explanation_quality)} · Correction {label(notes.correction_quality)}</p>
            <p>{notes.feedback}</p><Evidence evidence={notes.evidence} />
          </>}
        </section>;
      })}
      </details>
      {([["Deliverable feedback", feedback.deliverable],
        ["Professional reasoning", { professional_understanding: feedback.handover.professional_understanding,
          evidence_use: feedback.handover.evidence_use, limitations: feedback.handover.limitations }],
        ["Communication", { clarity: feedback.handover.clarity, structure: feedback.handover.structure,
          conciseness: feedback.handover.conciseness, professional_relevance: feedback.handover.professional_relevance }]] as const)
        .map(([heading, values]) => <details className="work-accordion" key={heading}>
          <summary>{heading}</summary>
          {Object.entries(values).map(([key, value]) => typeof value === "string"
            ? <p key={key}>{label(key)} · {value}</p> : Array.isArray(value) ? <Evidence key={key} evidence={value} /> : null)}
        </details>)}
      <h3>Improvement actions</h3>
      <ul>{feedback.improvements.map((item, i) => <li key={i}>{item}</li>)}</ul>
      <h3>Follow-up practice</h3>
      <ul>{feedback.practice.map((item, i) => <li key={i}>{item}</li>)}</ul>
    </article>
  </section>;
}

export function StudentExperience({ attempt, owner }: { attempt: string; owner: string }) {
  const prefix = `attempts/${attempt}`;
  const current = useQuery({ queryKey: ["experience", owner, attempt], queryFn: () => workflow<Experience>(`${prefix}/experience`) });
  const stage = current.data;
  const draft = useQuery({
    queryKey: ["review-draft", owner, attempt], queryFn: () => workflow<{ statements: Statement[] }>(`${prefix}/draft`),
    enabled: stage?.state === "reviewing" && !stage.review_submitted,
  });
  const coaching = useQuery({
    queryKey: ["review-coaching", owner, attempt],
    queryFn: () => workflow<ReviewCoaching>(prefix + "/review-coaching"),
    enabled: stage?.state === "reviewing" && stage.review_submitted,
  });
  const [applyingFeedback, setApplyingFeedback] = useState(false);
  const report = useQuery({
    queryKey: ["experience-report", owner, attempt], queryFn: () => workflow<Report>(`${prefix}/report`),
    enabled: stage?.state === "completed",
  });
  const [selectedStatement, setSelectedStatement] = useState(0);
  const [coachingView, setCoachingView] = useState<"strengths" | "practice">("practice");
  const [confirming, setConfirming] = useState(false);
  const confirmation = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (confirming) confirmation.current?.showModal(); }, [confirming]);
  const submitLock = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(path: string, payload: unknown, done: string) {
    if (submitLock.current) return;
    submitLock.current = true;
    setPending(true);
    setError("");
    setMessage("Saving…");
    try {
      const result = await post<{ status?: string }>(`${prefix}/${path}`, payload);
      setMessage(result.status === "running" ? "Feedback is being prepared. Check again shortly." : done);
      await current.refetch();
    } catch (error) {
      setMessage("");
      setError(path === "assessment"
        ? "Your submission is saved. Feedback couldn’t load right now. Try again in a moment."
        : error instanceof Error ? error.message : "Try again.");
    } finally {
      submitLock.current = false;
      setPending(false);
    }
  }

  if (!stage) return current.isError ? <div role="alert">
    <p>{current.error.message}</p><button className="button button--secondary" onClick={() => void current.refetch()}>Retry</button>
  </div> : <p role="status">Loading experience…</p>;

  const coachingStep = stage.state === "reviewing" && stage.review_submitted;
  const editing = Boolean(stage.deliverable) || applyingFeedback;
  const active = stage.state === "completed" ? 6 : stage.handover_submitted ? 5
    : stage.state === "review_finalised" ? 4 : coachingStep ? editing ? 3 : 2 : stage.state === "reviewing" ? 1 : 0;
  return <>
    <JourneyProgress active={active <= 1 ? 4 : active === 2 ? 5 : active === 3 ? 6 : 7} />
    <header className="experience-task"><h1>{stage.brief.title}</h1><p>{stage.role} · {stage.brief.deliverable}</p></header>
    <div className="activity-theatre experience-storyboard" data-workflow-presentation="storyboard">
    <aside className="activity-conversation" aria-label="Workplace guide">
      <div className="storyboard-portrait">
        <Character role={active === 1 ? "colleague" : "supervisor"}
          state={active === 6 ? "completed" : active === 1 ? pending || draft.isFetching ? "processing" : "presenting"
            : pending ? "reviewing" : active === 4 ? "listening" : "presenting"} />
      </div>
      <div className="activity-dialogue">
        <p className="eyebrow">{active === 1 ? "AI colleague" : "Supervisor"}</p>
        <p>{[
          "Before we look at a draft, tell me how you’d tackle the assignment.",
          "Here’s my draft. Use the evidence to decide what we can stand behind.",
          "Let’s look at your decisions before you write your own version.",
          "Take what you learned and put it into a work sample I can use.",
          "I’m listening. Tell me what you recommend and why.",
          "I’ve received your handover. When you’re ready, open your feedback.",
          "Your work sample is ready to revisit or share.",
        ][active]}</p>
      </div>
    </aside>
    <div className="document-panel storyboard-activity" aria-busy={pending}>
      <div className="simulation-evidence">
        <details><summary>Assignment and criteria</summary>
          <p>{stage.brief.objective}</p>
          <ul>{stage.brief.completion_criteria.map((item) => <li key={item}>{item}</li>)}</ul>
        </details>
        <details><summary>Evidence desk</summary>
          <div className="source-scroll">{stage.evidence.map((item) => <details key={item.id}>
            <summary>{item.location}</summary><p className="whitespace-pre-wrap">{item.text}</p></details>)}</div>
        </details>
      </div>
    <p className="workflow-status" role="status">{pending ? "Saving or processing your work…" : message}</p>{error && <p role="alert">{error}</p>}
    <fieldset disabled={pending}>
      {stage.state === "briefed" && <section>
        <h2>Independent reasoning</h2>
        <p>In a few lines, map out what you’d do and what you’d check.</p>
        <form onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const reasoning = Object.fromEntries(fields.map(([key]) => [key, data.get(key)]));
          void submit("reasoning", { ...reasoning, confidence: Number(data.get("confidence")) }, "Reasoning submitted.");
        }}>
          <div className="approach-grid">{fields.map(([key, title], index) => <label key={key}>{title}
            {index > 0 && stage.brief.reasoning_questions[index - 1] &&
              <span className="input-hint">{stage.brief.reasoning_questions[index - 1]}</span>}
            <textarea rows={2} name={key} required maxLength={12000} /></label>)}</div>
          <label>Initial confidence (0–100)<input name="confidence" type="number" min="0" max="100" required /></label>
          <button className="button">Submit independent reasoning</button>
        </form>
      </section>}
      {stage.state === "reviewing" && !stage.review_submitted && <section>
        <h2>Review the AI colleague’s draft</h2>
        {draft.isError ? <div role="alert"><p>{draft.error.message}</p>
          <button className="button button--secondary" onClick={() => void draft.refetch()}>Retry draft</button></div>
          : !draft.data ? <p>Loading the draft…</p> : <>
            <nav className="view-switch statement-switch" aria-label="Draft statements">
              {draft.data.statements.map((statement, index) => <button type="button" key={statement.id}
                aria-current={selectedStatement === index ? "step" : undefined}
                onClick={() => setSelectedStatement(index)}>
                Statement {index + 1}{stage.decisions.some((item) => item.statement_id === statement.id) ? " · Saved" : ""}
              </button>)}
            </nav>
            {draft.data.statements.map((statement, index) => <div key={statement.id} hidden={selectedStatement !== index}>
              <DecisionForm statement={statement} saved={stage.decisions.find((decision) => decision.statement_id === statement.id)}
                submit={(decision) => void submit("review", decision, "Decision saved.")} />
            </div>)}
            <div className="actions statement-actions">
              <button className="button button--secondary" disabled={selectedStatement === 0} onClick={() => setSelectedStatement(selectedStatement - 1)}>Previous statement</button>
              <button className="button button--secondary" disabled={selectedStatement === draft.data.statements.length - 1}
                onClick={() => setSelectedStatement(selectedStatement + 1)}>Next statement</button>
            </div>
            <label>Review progress<progress value={stage.decisions.length} max={draft.data.statements.length} /></label>
            <p>{stage.decisions.length} of {draft.data.statements.length} decisions saved.</p>
            <button className="button" disabled={stage.decisions.length !== draft.data.statements.length}
              onClick={() => setConfirming(true)}>Submit and lock review</button>
            {confirming && <dialog className="confirm-review panel" ref={confirmation} aria-labelledby="lock-title" onClose={() => setConfirming(false)}>
              <h3 id="lock-title">Lock your review?</h3><p>Your saved decisions will become final.</p>
              <div className="actions">
                <button className="button button--secondary" onClick={() => confirmation.current?.close()}>Keep editing</button>
                <button className="button" onClick={() => {
                  confirmation.current?.close();
                  void submit("review/submit", undefined, "Review submitted and locked.");
                }}>Confirm and lock review</button>
              </div>
            </dialog>}
          </>}
      </section>}
      {coachingStep && !editing && <section>
        <h2>Supervisor coaching</h2>
        <p>Use this feedback to decide what to keep, qualify or change in your own work.</p>
        {coaching.isError ? <div role="alert"><p>{coaching.error.message}</p>
          <button className="button button--secondary" onClick={() => void coaching.refetch()}>Retry coaching</button></div>
          : !coaching.data ? <p role="status">Loading your locked review…</p> : <>
            <div className="view-switch" role="group" aria-label="Coaching views">
              <button type="button" aria-pressed={coachingView === "strengths"} onClick={() => setCoachingView("strengths")}>What you did well</button>
              <button type="button" aria-pressed={coachingView === "practice"} onClick={() => setCoachingView("practice")}>What to improve</button>
            </div>
            <ul className="coaching-points">
              {coaching.data.items.filter(item => item.judgment.decision_correct === (coachingView === "strengths")).map(item =>
                <li key={item.statement_id}><strong>{item.next_action}</strong><p>{item.consequence}</p>
                  <details className="activity-disclosure"><summary>Decision and evidence</summary>
                    {item.reasoning_anchor === false && <p>Connect your reason to a specific fact or limit from the source. The decision alone does not show that connection.</p>}
                    <blockquote>{item.statement}</blockquote><p>{item.decision.reasoning}</p>
                    <SourceEvidence citations={item.evidence} />
                  </details></li>)}
              {!coaching.data.items.some(item => item.judgment.decision_correct === (coachingView === "strengths")) &&
                <li>{coachingView === "strengths" ? "Open What to improve to see the checks you can practise." : "Your saved decisions agreed with the verified draft review. Use the same checks in your work sample."}</li>}
            </ul>
            <button className="button" onClick={() => setApplyingFeedback(true)}>Apply this feedback</button>
          </>}
      </section>}
      {coachingStep && editing && <section>
        <h2>Write your workplace deliverable</h2>
        <p>Prepare your {stage.brief.deliverable} for {stage.brief.audience}.</p>
        {coaching.data && <details className="work-accordion"><summary>Review coaching reminders</summary>
          {coaching.data.items.filter((item) => item.judgment.mistaken).map((item) =>
            <div key={item.statement_id}><p>{item.next_action}</p><SourceEvidence citations={item.evidence} /></div>)}
        </details>}
        <TextSubmission title="Your deliverable" saved={stage.deliverable} limit={12000} criteria={stage.brief.completion_criteria}
          submit={(content, final) => void submit(`deliverable/${final ? "submit" : "save"}`, { content },
            final ? "Deliverable submitted." : "Deliverable saved.")} />
      </section>}
      {stage.state === "review_finalised" && <section>
        <h2>{stage.handover_submitted ? "Assessment and feedback" : "Professional handover"}</h2>
        {stage.handover_submitted ? <p>Your written handover is saved. Generate feedback from the work and decisions you submitted.</p> : <>
        <p>Brief {stage.brief.audience} in about 60–90 seconds.</p>
        <ul className="pitch-beats"><li>Lead with your recommendation.</li><li>Explain one decision and its evidence.</li><li>Name a limitation and your next step.</li></ul><PitchRehearsal /></>}
        <details><summary>Your submitted deliverable</summary><p className="whitespace-pre-wrap">{stage.deliverable}</p></details>
        {stage.handover_submitted
          ? <button className="button" onClick={() => void submit("assessment", undefined, "Feedback generated.")}>
            Generate feedback or check status
          </button>
          : <TextSubmission title="Your written handover" saved={stage.handover} limit={8000} followup={stage.handover_followup}
            submit={(content, final) => void submit(`handover/${final ? "submit" : "save"}`, { content },
              final ? "Handover submitted." : "Handover saved.")} />}
      </section>}
    </fieldset>
    {stage.state === "completed" && (report.data ? <Results report={report.data} />
      : report.isError ? <div role="alert"><p>{report.error.message}</p>
        <button className="button button--secondary" onClick={() => void report.refetch()}>Retry report</button></div>
      : <p role="status">Loading report…</p>)}
    </div></div>
    <div className="workflow-actions experience-exit"><Link className="button button--secondary" href="/dashboard">
      {active === 6 ? "Back to workspace" : "Exit to workspace"}
    </Link></div>
  </>;
}
