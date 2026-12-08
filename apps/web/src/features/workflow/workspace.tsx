"use client";

import Link from "next/link";
import { Character } from "@/components/character";
import { FileUpload } from "@/components/file-upload";
import { useState, type FormEvent } from "react";
import { post, workflow, type Attempt, type Brief, type Candidate, type Citation, type Course,
  type Job, type Selection, type Statement, type Status } from "./client";

type Saved = { job?: string; course?: string; selection?: Selection };
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const label = (value: string) => value.replaceAll("_", " ");

function Evidence({ citations }: { citations: Citation[] }) {
  return citations.length > 0 && (
    <ul>{citations.map((item, index) => (
      <li key={index}><small>{item.segment_id} · {item.quote}</small></li>
    ))}</ul>
  );
}

export function Workspace({ owner }: { owner: string }) {
  const key = `shift-workflow-${owner}`;
  const [job, setJob] = useState<Job>();
  const [course, setCourse] = useState<Course>();
  const [matches, setMatches] = useState<Candidate[]>();
  const [selected, setSelected] = useState("");
  const [override, setOverride] = useState("");
  const [selection, setSelection] = useState<Selection>();
  const [status, setStatus] = useState<Status>();
  const [brief, setBrief] = useState<Brief>();
  const [attempt, setAttempt] = useState<Attempt>();
  const [draft, setDraft] = useState<Statement[]>();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  async function remember(data: Saved) {
    try { sessionStorage.setItem(key, JSON.stringify(data)); } catch { /* optional tab restore */ }
    await post<Saved>('experience-cursor', data);
  }

  function resetChallenge() {
    setSelection(undefined);
    setStatus(undefined);
    setBrief(undefined);
    setAttempt(undefined);
    setDraft(undefined);
  }

  function resetSources() {
    resetChallenge();
    setMatches(undefined);
    setSelected("");
    setOverride("");
  }

  async function run(stage: string, action: () => Promise<void>) {
    setBusy(stage);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The request failed.");
    } finally {
      setBusy("");
    }
  }

  function form(stage: string, action: (body: FormData) => Promise<void>) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      void run(stage, () => action(data));
    };
  }

  async function handleStatus(result: Status) {
    setStatus(result);
    if (result.state === "verified") {
      setBrief(await workflow<Brief>(`challenges/${result.id}/brief`));
    }
  }

  async function requestChallenge(input: Selection, retry = false) {
    setSelection(input);
    await remember({ job: input.job_id, course: input.coursework_id, selection: input });
    await handleStatus(await post<Status>(`challenges${retry ? "?retry=true" : ""}`, input));
  }

  async function restore() {
    let saved = await workflow<Saved>("experience-cursor").catch((error: unknown) => {
      const local = sessionStorage.getItem(key);
      if (!local) throw error;
      return JSON.parse(local) as Saved;
    });
    const local = sessionStorage.getItem(key);
    if (!saved.job && !saved.course && local) saved = JSON.parse(local) as Saved;
    if (!saved.job && !saved.course) {
      setMessage("You have no saved setup yet.");
      return;
    }
    const [savedJob, savedCourse] = await Promise.all([
      saved.job ? workflow<Job>(`job-analyses/${saved.job}`) : undefined,
      saved.course ? workflow<Course>(`coursework/${saved.course}`) : undefined,
    ]);
    resetSources();
    setJob(savedJob);
    setCourse(savedCourse);
    if (saved.selection) {
      setSelected(saved.selection.responsibility_id);
      setOverride(saved.selection.classification_override ?? "");
      await requestChallenge(saved.selection);
    }
  }

  return (
    <div className="discover-layout">
      <div className="panel workflow-guide"><div><p className="eyebrow">Discover</p><h2>Find the connection</h2><p>Bring a real job posting and a piece of your coursework.</p></div><Character role={busy ? "colleague" : "mentor"} state={busy ? "working" : status ? "encouragement" : "pointing"}/></div>
      <nav className="workflow-path" aria-label="Discovery progress">{["Explore a role", "Bring your coursework", "Match evidence", "Workplace briefing"].map((step, index) => <span key={step} aria-current={index === (brief ? 3 : job && course ? 2 : job ? 1 : 0) ? "step" : undefined}>{step}</span>)}</nav>
      <button className="text-link" type="button" disabled={!!busy}
        onClick={() => void run("Restoring saved workflow…", restore)}>Continue saved setup</button>
      <p className="workflow-status" role="status">{busy}</p>
      {message && <p role="alert">{message}</p>}
      <fieldset disabled={!!busy}>
        <section aria-labelledby="job-stage">
          <h2 id="job-stage">1. Analyse a job posting</h2>
          <form onSubmit={form("Analysing job posting…", async (data) => {
            const record = await post<Job>("job-analyses", {
              posting_text: text(data, "posting"), source_url: text(data, "url") || null,
              title: text(data, "title") || null, organisation: text(data, "organisation") || null,
            });
            resetSources();
            setJob(record);
            await remember({ job: record.id, course: course?.id });
          })}>
            <label>Job posting<textarea name="posting" minLength={30} maxLength={50000} required rows={6} /></label>
            <label>Source URL (optional)<input type="url" name="url" /></label>
            <label>Job title (optional)<input name="title" maxLength={250} /></label>
            <label>Organisation (optional)<input name="organisation" maxLength={250} /></label>
            <button className="button">Analyse posting</button>
          </form>
          {job && <div className="workflow-results">
            <h3>{job.analysis.title?.text ?? "Analysed posting"}</h3>
            {job.analysis.organisation && <p>{job.analysis.organisation.text}</p>}
            <p>{job.analysis.summary}</p>
            <p>{job.classification_notice}</p>
            {job.analysis.industry_estimate && <p>Estimated industry · {job.analysis.industry_estimate}</p>}
            <p>Competency reference · {job.framework}</p>
            {([
              ["Required skills", job.analysis.required_skills],
              ["Preferred skills", job.analysis.preferred_skills],
              ["Stated deliverables", job.analysis.stated_deliverables],
            ] as const).map(([heading, facts]) => facts.length > 0 && (
              <details key={heading}><summary>{heading}</summary><ul>{facts.map((fact, index) => (
                <li key={index}>{fact.text}<Evidence citations={fact.evidence} /></li>
              ))}</ul></details>
            ))}
            {job.analysis.responsibilities.map((item, index) => (
              <details key={job.responsibility_ids[index]}>
                <summary>{item.responsibility.text} · {label(item.classification)}</summary>
                <p>{item.student_explanation}</p><p>{item.rationale}</p>
                <p>{item.limitations}</p><p>{item.human_judgement}</p>
                {item.competencies.length > 0 && <p>{item.competencies.join(", ")}</p>}
                <Evidence citations={item.responsibility.evidence} />
              </details>
            ))}
          </div>}
        </section>
        <section aria-labelledby="course-stage">
          <h2 id="course-stage">2. Add coursework</h2>
          <form onSubmit={form("Extracting coursework and checking evidence…", async (data) => {
            const title = text(data, "title");
            const file = data.get("file");
            let record: Course;
            if (file instanceof File && file.size) {
              const extension = file.name.split(".").pop()?.toLowerCase();
              const type = extension === "pdf" ? "application/pdf" : extension === "docx"
                ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                : extension === "txt" ? "text/plain" : null;
              if (!type) throw new Error("Choose a PDF, DOCX or TXT file.");
              if (file.size > 10485760) throw new Error("Choose a file under 10 MiB.");
              if (text(data, "coursework")) throw new Error("Provide either a file or pasted text.");
              record = await workflow<Course>(`coursework/upload?title=${encodeURIComponent(title)}`, {
                method: "POST", body: file, headers: { "Content-Type": type },
              });
            } else {
              record = await post<Course>("coursework/text", { title, text: text(data, "coursework") });
            }
            resetSources();
            setCourse(record);
            await remember({ job: job?.id, course: record.id });
          })}>
            <label>Coursework title<input name="title" maxLength={250} required /></label>
            <FileUpload />
            <label>Or paste coursework<textarea name="coursework" maxLength={50000} rows={6} /></label>
            <button className="button">Process coursework</button>
          </form>
          {course && <div className="workflow-results">
            <h3>{course.title}</h3><p>{course.context.topic}</p>
            {[...course.context.findings, ...course.context.quantitative_observations].map((item, index) => (
              <div key={index}><p>{item.text}</p><Evidence citations={item.evidence} /></div>
            ))}
            <details><summary>Extracted source material</summary>{course.segments.map((segment) => (
              <div key={segment.id}><h4>{segment.location} · {segment.id}</h4><p>{segment.text}</p></div>
            ))}</details>
          </div>}
        </section>
        {job && course && <section aria-labelledby="match-stage">
          <h2 id="match-stage">3. Select a workplace responsibility</h2>
          <button className="button" type="button" onClick={() => void run("Finding coursework matches…", async () => {
            const data = await post<{ candidates: Candidate[] }>("matches", { job_id: job.id, coursework_id: course.id });
            setMatches(data.candidates);
          })}>Find matches</button>
          {matches && <div className="workflow-results">
            {matches.map((candidate) => (
              <div key={candidate.responsibility_id}>
                <label className="workflow-choice">
                  <input type="radio" name="responsibility" value={candidate.responsibility_id}
                    checked={selected === candidate.responsibility_id} disabled={candidate.suitability === "insufficient"}
                    onChange={() => { resetChallenge(); setSelected(candidate.responsibility_id); }} />
                  {job.analysis.responsibilities[job.responsibility_ids.indexOf(candidate.responsibility_id)]
                    ?.responsibility.text} · {candidate.suitability}
                </label>
                <p>{candidate.explanation}</p>
                {candidate.potential_task && <p>{candidate.potential_task} · {candidate.deliverable}</p>}
                {candidate.missing_information.length > 0 && <p>Missing · {candidate.missing_information.join(", ")}</p>}
                <Evidence citations={candidate.evidence} />
              </div>
            ))}
            <label>Override AI classification (optional)
              <select value={override} onChange={(event) => { resetChallenge(); setOverride(event.target.value); }}>
                <option value="">Use AI estimate</option>
                {["ai_capable", "ai_assisted", "human_led", "uncertain"].map((value) =>
                  <option value={value} key={value}>{label(value)}</option>)}
              </select>
            </label>
          </div>}
          {selected && !status && <button className="button" type="button"
            onClick={() => void run("Generating and independently checking the challenge…", () =>
              requestChallenge(selection ?? { job_id: job.id, coursework_id: course.id,
                responsibility_id: selected, idempotency_key: crypto.randomUUID(),
                classification_override: override || null }))}>Generate challenge</button>}
          {status?.state === "generating" && <div>
            <p>Generation is in progress. Check the saved status or resume if the earlier request was interrupted.</p>
            <button className="text-link" type="button" onClick={() => void run("Checking challenge status…", async () =>
              handleStatus(await workflow<Status>(`challenges/${status.id}/status`)))}>Refresh status</button>
          </div>}
          {status?.state === "failed" && selection && <div>
            <p role="alert">Challenge generation failed · {label(status.error_code ?? "generation interrupted")}.</p>
            <button className="button" type="button" onClick={() => void run("Retrying challenge generation…", () =>
              requestChallenge(selection, true))}>Retry challenge</button>
          </div>}
        </section>}
        {brief && status && <section aria-labelledby="brief-stage">
          <h2 id="brief-stage">4. Read the supervisor brief</h2>
          <div className="workflow-results">
            <h3>{brief.title}</h3><p>{brief.scenario}</p><p>{brief.supervisor_brief}</p>
            <p>Objective · {brief.objective}</p><p>Audience · {brief.audience}</p><p>Deliverable · {brief.deliverable}</p>
            {([["Constraints", brief.constraints], ["Reasoning questions", brief.reasoning_questions],
              ["Completion criteria", brief.completion_criteria]] as const).map(([heading, items]) => (
              <div key={heading}><h4>{heading}</h4><ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
            ))}
            <Evidence citations={brief.evidence} />
          </div>
          {!attempt && <button className="button" type="button" onClick={() => void run("Opening your saved attempt…", async () =>
            setAttempt(await post<Attempt>(`challenges/${status.id}/attempts`)))}>Start or resume attempt</button>}
        </section>}
        {attempt && <section aria-labelledby="reason-stage">
          <h2 id="reason-stage">5. Submit independent reasoning</h2>
          {attempt.state === "briefed" ? <form onSubmit={form("Saving your reasoning…", async (data) => {
            setAttempt(await post<Attempt>(`attempts/${attempt.id}/reasoning`, {
              understanding: text(data, "understanding"), approach: text(data, "approach"),
              evidence: text(data, "evidence"), risks: text(data, "risks"), confidence: Number(data.get("confidence")),
            }));
          })}>
            {([["understanding", "What is the task?"], ["approach", "What approach would you take?"],
              ["evidence", "What evidence is relevant?"], ["risks", "What risks or limitations do you see?"]] as const)
              .map(([name, title]) => <label key={name}>{title}<textarea name={name} rows={3} maxLength={12000} required /></label>)}
            <label>Initial confidence (0–100)<input name="confidence" type="number" min={0} max={100} required /></label>
            <button className="button">Submit reasoning</button>
          </form> : <p>Independent reasoning submitted.</p>}
        </section>}
        {attempt && attempt.state !== "briefed" && <section aria-labelledby="draft-stage">
          <h2 id="draft-stage">6. Open the AI colleague draft</h2>
          {!draft && <button className="button" type="button" onClick={() => void run("Loading draft…", async () => {
            const result = await workflow<{ statements: Statement[] }>(`attempts/${attempt.id}/draft`);
            setDraft(result.statements);
          })}>Reveal draft</button>}
          <Link className="text-link" href={`/dashboard/workflow?attempt=${attempt.id}`}>Continue to review</Link>
          {draft && <ol className="workflow-results">{draft.map((item) => (
            <li key={item.id}><h3>{item.section}</h3><p>{item.text}</p><Evidence citations={item.evidence} /></li>
          ))}</ol>}
        </section>}
      </fieldset>
    </div>
  );
}
