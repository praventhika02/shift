"use client";

import { Character } from "@/components/character";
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
  deliverable: string | null; handover: string | null;
};
type Judgment = {
  statement_id: string; mistaken: boolean; flagged: boolean; decision_correct: boolean; confidence: number;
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
    <li key={i}>{item.segment_id} · {item.quote}</li>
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
      <h3>{statement.section}</h3>
      <p>{statement.text}</p>
      <Evidence evidence={statement.evidence} />
      <label>Decision<select aria-label="Decision" required {...register("action")}>
        <option value="">Choose a decision</option><option value="accept">Accept</option>
        <option value="modify">Modify</option><option value="reject">Reject</option>
      </select></label>
      <label>Reasoning<textarea required maxLength={2500} {...register("reasoning")} /></label>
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

function TextSubmission({ title, saved, limit, submit }: {
  title: string; saved: string | null; limit: number; submit: (content: string, final: boolean) => void;
}) {
  const schema = z.object({ content: z.string().trim().min(1).max(limit) });
  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema), defaultValues: { content: saved ?? "" },
  });
  return <form onSubmit={handleSubmit(({ content }, event) => {
    const button = (event?.nativeEvent as SubmitEvent | undefined)?.submitter;
    submit(content, button instanceof HTMLButtonElement && button.value === "submit");
  })}>
    <label>{title}<textarea rows={9} maxLength={limit} required {...register("content")} /></label>
    {errors.content && <p role="alert">Enter your work within {limit.toLocaleString()} characters.</p>}
    <button className="button" value="save">Save draft</button>
    <button className="button" value="submit">Submit final version</button>
  </form>;
}

function Results({ report }: { report: Report }) {
  const { experience, metrics, feedback } = report;
  const rate = (value: number | null) => value === null ? "Not applicable" : `${(value * 100).toFixed(1)}%`;
  function download() {
    const lines = document.getElementById("report-content")?.innerText ?? "";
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
      <p>Evidence and coaching from a simulated workplace exercise.</p>
      <p>Role · {experience.role}</p><p>Task · {experience.brief.objective}</p>
      <p>Coursework · {experience.coursework_title}</p>
      <h3>Measured review outcomes</h3>
      <div className="metric-grid">{([
        ["Verified mistakes", metrics.mistakes], ["Detected", metrics.detected], ["Missed", metrics.missed],
        ["False alarms", metrics.false_alarms], ["Correct acceptances", metrics.correct_accepted],
      ] as const).map(([name, value]) => <div key={name}><strong>{value}</strong>{name}</div>)}</div>
      <p>Detection rate {rate(metrics.detection_rate)} · False-alarm rate {rate(metrics.false_alarm_rate)}</p>
      <p>Mean confidence {metrics.mean_confidence === null ? "Not applicable" : `${metrics.mean_confidence.toFixed(1)} / 100`}
        {" "}· Agreement with the verified key {rate(metrics.accuracy)}</p>
      <h3>Model-assisted coaching</h3>
      <h4>Independent reasoning</h4>
      {Object.entries(report.initial_reasoning).map(([key, value]) => <p key={key}>{label(key)} · {value}</p>)}
      <p>{feedback.independent_reasoning}</p>
      {report.draft.map((statement) => {
        const judgment = metrics.judgments.find((value) => value.statement_id === statement.id);
        const decision = experience.decisions.find((value) => value.statement_id === statement.id);
        const notes = feedback.statements.find((value) => value.statement_id === statement.id);
        return <section className="decision-card editor-panel" key={statement.id}>
          <h3>{statement.section}</h3><p>{statement.text}</p>
          <p>{judgment?.mistaken ? "Verified mistake" : "Supported statement"} · {decision?.action}
            {" "}· Confidence {judgment?.confidence}/100</p>
          <p>{decision?.reasoning}</p>{decision?.correction && <p>Correction · {decision.correction}</p>}
          {notes && <>
            <p>Explanation {label(notes.explanation_quality)} · Correction {label(notes.correction_quality)}</p>
            <p>{notes.feedback}</p><Evidence evidence={notes.evidence} />
          </>}
        </section>;
      })}
      <h3>Final deliverable</h3><p className="whitespace-pre-wrap">{experience.deliverable}</p>
      <h3>Written handover</h3><p className="whitespace-pre-wrap">{experience.handover}</p>
      {([["Deliverable feedback", feedback.deliverable], ["Handover coaching", feedback.handover]] as const)
        .map(([heading, values]) => <section key={heading}>
          <h3>{heading}</h3>
          {Object.entries(values).map(([key, value]) => typeof value === "string"
            ? <p key={key}>{label(key)} · {value}</p> : <Evidence key={key} evidence={value} />)}
        </section>)}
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
    enabled: stage?.state === "reviewing",
  });
  const report = useQuery({
    queryKey: ["experience-report", owner, attempt], queryFn: () => workflow<Report>(`${prefix}/report`),
    enabled: stage?.state === "completed",
  });
  const [confirming, setConfirming] = useState(false);
  const confirmation = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (confirming) confirmation.current?.showModal(); }, [confirming]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(path: string, payload: unknown, done: string) {
    setPending(true);
    setError("");
    setMessage("Saving…");
    try {
      const result = await post<{ status?: string }>(`${prefix}/${path}`, payload);
      setMessage(result.status === "running" ? "Feedback is being prepared. Check again shortly." : done);
      await current.refetch();
    } catch (error) {
      setMessage("");
      setError(error instanceof Error ? error.message : "Try again.");
    } finally {
      setPending(false);
    }
  }

  if (!stage) return current.isError ? <div role="alert">
    <p>{current.error.message}</p><button onClick={() => void current.refetch()}>Retry</button>
  </div> : <p role="status">Loading experience…</p>;

  const active = stage.state === "completed" ? 4 : stage.state === "review_finalised" ? 3
    : stage.review_submitted ? 2 : stage.state === "reviewing" ? 1 : 0;
  return <>
    <p className="eyebrow">Workplace simulation</p>
    <h1>{stage.brief.title}</h1>
    <nav className="workflow-path" aria-label="Workplace experience progress">
      {["Reasoning", "AI review", "Deliverable", "Handover", "Report"].map((step, index) =>
        <span key={step} aria-current={index === active ? "step" : undefined}>{step}</span>)}
    </nav>
    <div className="experience-grid">
    <aside className="context-panel panel" aria-label="Workplace brief and evidence">
    <Character role={active === 1 ? "colleague" : "supervisor"}
      state={active === 4 ? "completed" : active === 3 ? pending ? "reviewing" : "waiting" : active === 1 && pending ? "processing" : "presenting"}/>
    <h2>Supervisor brief</h2>
    <p>{stage.brief.supervisor_brief}</p>
    <p>Audience · {stage.brief.audience}</p><p>Deliverable · {stage.brief.deliverable}</p>
    <details><summary>Task requirements</summary>
      <p>{stage.brief.scenario}</p><p>{stage.brief.objective}</p>
      <ul>{[...stage.brief.constraints, ...stage.brief.completion_criteria].map((item, i) =>
        <li key={i}>{item}</li>)}</ul>
    </details>
    <details><summary>Source evidence · {stage.coursework_title}</summary>
      <ul>{stage.evidence.map((item) => <li key={item.id}>{item.id} · {item.location} · {item.text}</li>)}</ul>
    </details>
    </aside>
    <div className="document-panel panel" aria-busy={pending}>
    <p className="workflow-status" role="status">{pending ? "Saving or processing your work…" : message}</p>{error && <p role="alert">{error}</p>}
    <fieldset disabled={pending}>
      {stage.state === "briefed" && <section>
        <h2>Independent reasoning</h2>
        <ul>{stage.brief.reasoning_questions.map((item, i) => <li key={i}>{item}</li>)}</ul>
        <form onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const reasoning = Object.fromEntries(fields.map(([key]) => [key, data.get(key)]));
          void submit("reasoning", { ...reasoning, confidence: Number(data.get("confidence")) }, "Reasoning submitted.");
        }}>
          {fields.map(([key, title]) => <label key={key}>{title}<textarea name={key} required maxLength={12000} /></label>)}
          <label>Initial confidence (0–100)<input name="confidence" type="number" min="0" max="100" required /></label>
          <button className="button">Submit independent reasoning</button>
        </form>
      </section>}
      {stage.state === "reviewing" && !stage.review_submitted && <section>
        <h2>Review the AI colleague’s draft</h2>
        {draft.isError ? <div role="alert"><p>{draft.error.message}</p>
          <button onClick={() => void draft.refetch()}>Retry draft</button></div>
          : !draft.data ? <p>Loading the draft…</p> : <>
            {draft.data.statements.map((statement) => <DecisionForm key={statement.id} statement={statement}
              saved={stage.decisions.find((decision) => decision.statement_id === statement.id)}
              submit={(decision) => void submit("review", decision, "Decision saved.")} />)}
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
      {stage.state === "reviewing" && stage.review_submitted && <section>
        <h2>Write your workplace deliverable</h2>
        <p>Prepare your {stage.brief.deliverable} for {stage.brief.audience}.</p>
        <details><summary>Review decisions</summary>
          <ul>{stage.decisions.map((value) => <li key={value.statement_id}>
            {value.action} · {value.reasoning} {value.correction && `· ${value.correction}`}
          </li>)}</ul>
        </details>
        <TextSubmission title="Your deliverable" saved={stage.deliverable} limit={12000}
          submit={(content, final) => void submit(`deliverable/${final ? "submit" : "save"}`, { content },
            final ? "Deliverable submitted." : "Deliverable saved.")} />
      </section>}
      {stage.state === "review_finalised" && <section>
        <h2>Professional handover</h2>
        <p>Brief {stage.brief.audience} on your work towards this objective. {stage.brief.objective}</p>
        <p>Explain your findings, key decisions, evidence, limitations and next actions.</p>
        <details><summary>Your submitted deliverable</summary><p className="whitespace-pre-wrap">{stage.deliverable}</p></details>
        {stage.handover_submitted
          ? <button className="button" onClick={() => void submit("assessment", undefined, "Feedback generated.")}>
            Generate feedback or check status
          </button>
          : <TextSubmission title="Your written handover" saved={stage.handover} limit={8000}
            submit={(content, final) => void submit(`handover/${final ? "submit" : "save"}`, { content },
              final ? "Handover submitted." : "Handover saved.")} />}
      </section>}
    </fieldset>
    {stage.state === "completed" && (report.data ? <Results report={report.data} />
      : report.isError ? <div role="alert"><p>{report.error.message}</p>
        <button onClick={() => void report.refetch()}>Retry report</button></div>
      : <p role="status">Loading report…</p>)}
    </div></div>
  </>;
}
