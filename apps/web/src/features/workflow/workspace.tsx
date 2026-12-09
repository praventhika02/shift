"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Flag } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Character } from "@/components/character";
import { FileUpload } from "@/components/file-upload";
import { StudentExperience } from "./experience";
import { JourneyProgress } from "./journey-progress";
import { post, workflow, WorkflowError, type Attempt, type Brief, type Course, type Job, type MatchResult,
  type SavedSetup, type Selection, type Status } from "./client";
import { MissionDetail, CourseworkInsights, RoleInsights, SupervisorBrief, practiceFeasibility, supportsPractice, words } from "./insights";

const steps = ["Explore a role", "Connect your coursework", "Choose an assignment", "Meet your supervisor"] as const;
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const cachedMatches = (job: string, course: string) =>
  workflow<MatchResult | null>(`matches?job_id=${encodeURIComponent(job)}&coursework_id=${encodeURIComponent(course)}`)
    .catch((error: unknown) => {
      // Phase 4.1 exposed POST only. Keep the saved sources available while it is upgraded.
      if (error instanceof WorkflowError && error.status === 405) return null;
      throw error;
    });

type Initial = { saved: SavedSetup; job?: Job; course?: Course; matches?: MatchResult | null; brief?: Brief; status?: Status | null };

async function loadSetup(fresh: boolean): Promise<Initial> {
  const saved = await workflow<SavedSetup>("experience-cursor");
  if (fresh || saved.attempt) return { saved };
  const { job, course, challenge } = saved;
  const [jobRecord, courseRecord, matches, status] = await Promise.all([
    job ? workflow<Job>(`job-analyses/${job}`) : undefined,
    course ? workflow<Course>(`coursework/${course}`) : undefined,
    job && course ? cachedMatches(job, course) : undefined,
    challenge ? workflow<Status>(`challenges/${challenge.id}/status`) : undefined,
  ]);
  const brief = status?.state === "verified" ? await workflow<Brief>(`challenges/${status.id}/brief`) : undefined;
  return { saved, job: jobRecord, course: courseRecord, matches, brief, status };
}

export function Workspace({ owner, fresh }: { owner: string; fresh: boolean }) {
  const request = useQuery({
    queryKey: ["setup-editor", owner, fresh],
    queryFn: () => loadSetup(fresh),
    gcTime: 0,
  });
  if (request.isPending) return <p className="workspace-surface" role="status">Loading your setup…</p>;
  if (request.isError) return <div className="workspace-surface" role="alert">
    <p>{request.error.message}</p><button className="button button--secondary" onClick={() => void request.refetch()}>Retry setup</button>
  </div>;
  if (!fresh && request.data.saved.attempt) {
    return <StudentExperience key={request.data.saved.attempt} attempt={request.data.saved.attempt} owner={owner} />;
  }
  return <Wizard initial={request.data} owner={owner} fresh={fresh} />;
}

function Wizard({ initial, owner, fresh }: { initial: Initial; owner: string; fresh: boolean }) {
  const router = useRouter();
  const query = useQueryClient();
  const [job, setJob] = useState(initial.job);
  const [course, setCourse] = useState(initial.course);
  const [matches, setMatches] = useState(initial.matches);
  const [selection, setSelection] = useState(fresh ? null : initial.saved.selection);
  const [selected, setSelected] = useState(fresh ? "" : initial.saved.selection?.responsibility_id ?? "");
  const [override, setOverride] = useState(fresh ? "" : initial.saved.selection?.classification_override ?? "");
  const [status, setStatus] = useState(initial.status);
  const [brief, setBrief] = useState(initial.brief);
  const [step, setStep] = useState(initial.brief ? 3 : initial.job && initial.course ? 2 : initial.job ? 1 : 0);
  const [editingRole, editRole] = useState(!initial.job);
  const [editingCourse, editCourse] = useState(!initial.course);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [roleErrors, setRoleErrors] = useState<Record<string, string>>({});
  const [contribution, setContribution] = useState(fresh ? "" : initial.saved.contribution ?? "");
  const [savedContribution, setSavedContribution] = useState(contribution);
  const [replacesSetup, setReplacesSetup] = useState(fresh && Boolean(initial.saved.job || initial.saved.course) && !initial.saved.attempt);
  const lock = useRef(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const furthest = brief ? 3 : job && course ? 2 : job ? 1 : 0;

  function go(value: number) {
    setStep(value);
    setError("");
    requestAnimationFrame(() => { titleRef.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: "instant" }); });
  }

  async function remember(value: SavedSetup) {
    // Empty contribution is the default and remains compatible with an older API process.
    const { contribution: note, ...references } = value;
    try {
      await post<SavedSetup>("experience-cursor", note ? { ...references, contribution: note } : references);
    } catch (cause) {
      if (cause instanceof WorkflowError && cause.status === 422) {
        throw new Error(`Could not save your setup. ${cause.fields.contribution ?? cause.message}`);
      }
      throw cause;
    }
    // Once the first record is saved, a refresh should resume it, not start over.
    if (fresh && window.location.search === "?setup=new") {
      window.history.replaceState(null, "", "/dashboard/workflow");
    }
    setSavedContribution(value.contribution ?? "");
    setReplacesSetup(false);
    void query.invalidateQueries({ queryKey: ["dashboard-setup", owner] });
  }

  async function run(message: string, action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(message);
    setError("");
    try { await action(); }
    catch (cause) { setError(cause instanceof WorkflowError && cause.status === 503
      ? "The AI service is temporarily unavailable. Your saved setup is still here. Try again shortly."
      : cause instanceof Error ? cause.message : "The request could not be completed."); }
    finally { lock.current = false; setBusy(""); }
  }

  function onForm(event: FormEvent<HTMLFormElement>, message: string, action: (data: FormData) => Promise<void>) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    void run(message, () => action(body));
  }

  function clearSelection() {
    setSelected(""); setOverride(""); setSelection(null); setStatus(null); setBrief(undefined);
  }

  function canReplace(includeMatches = false) {
    return !(replacesSetup || selection || brief || (includeMatches && matches)) ||
      window.confirm("Replace this saved setup or assignment? Existing formal attempts will still be available in My Experiences.");
  }

  async function saveRole(body: FormData, force = false) {
    setRoleErrors({});
    const posting = text(body, "posting");
    const payload = { posting_text: posting, title: text(body, "title") || null,
      organisation: text(body, "organisation") || null, source_url: text(body, "url") || null };
    const errors: Record<string, string> = {};
    if (posting.length < 30 || posting.length > 50000) errors.posting_text = "Paste 30 to 50,000 characters, including the duties you want to explore.";
    if (payload.source_url) {
      try {
        const url = new URL(payload.source_url);
        if (!["http:", "https:"].includes(url.protocol) || payload.source_url.length > 2083) throw new Error();
      } catch {
        errors.source_url = "Use a full http:// or https:// address, or leave it blank.";
      }
    }
    if (Object.keys(errors).length) { setRoleErrors(errors); return; }
    if (!force && job?.posted && Object.entries(payload).every(([key, value]) => (job.posted?.[key as keyof NonNullable<Job["posted"]>] ?? null) === value)) {
      editRole(false);
      return;
    }
    if (!canReplace(true)) return;
    let result: Job;
    try {
      result = await post<Job>("job-analyses", payload);
    } catch (cause) {
      if (cause instanceof WorkflowError) setRoleErrors(cause.fields);
      throw cause;
    }
    await remember({ job: result.id, course: course?.id, contribution: contribution || null });
    setJob(result); setMatches(null); clearSelection(); editRole(false);
  }

  async function saveCourse(body: FormData) {
    if (!canReplace(true)) return;
    const title = text(body, "title");
    const file = body.get("file");
    let result: Course;
    if (file instanceof File && file.size) {
      const extension = file.name.split(".").pop()?.toLowerCase();
      const type = extension === "pdf" ? "application/pdf" : extension === "docx"
        ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : extension === "txt" ? "text/plain" : null;
      if (!type || file.size > 10485760) throw new Error("Choose a PDF, DOCX or TXT file up to 10 MiB.");
      if (text(body, "coursework")) throw new Error("Provide either a file or pasted text.");
      result = await workflow<Course>(`coursework/upload?title=${encodeURIComponent(title)}`, {
        method: "POST", body: file, headers: { "Content-Type": type },
      });
    } else {
      result = await post<Course>("coursework/text", { title, text: text(body, "coursework") });
    }
    if (result.id !== course?.id) {
      await remember({ job: job?.id, course: result.id });
      setMatches(null); clearSelection(); setContribution("");
    }
    setCourse(result); editCourse(false);
  }

  async function generate(retry = false) {
    if (!job || !course || !matches?.candidates.some((item) => item.responsibility_id === selected && supportsPractice(item))) return;
    const next: Selection = selection ?? { job_id: job.id, coursework_id: course.id, responsibility_id: selected,
      idempotency_key: crypto.randomUUID(), classification_override: override || null };
    await remember({ job: job.id, course: course.id, contribution: contribution || null, selection: next });
    setSelection(next);
    await checkStatus(await post<Status>(`challenges${retry ? "?retry=true" : ""}`, next));
  }

  async function checkStatus(next: Status) {
    setStatus(next);
    if (next.state === "verified") {
      setBrief(await workflow<Brief>(`challenges/${next.id}/brief`));
      go(3);
    }
  }

  function choose(responsibility: string, classification = override) {
    if (responsibility === selected && classification === override) return;
    if (selection && !canReplace()) return;
    if (!selection) { setSelected(responsibility); setOverride(classification); return; }
    void run("Updating saved selection…", async () => {
      await remember({ job: job?.id, course: course?.id, contribution: contribution || null });
      clearSelection(); setSelected(responsibility); setOverride(classification);
    });
  }

  const options = matches?.candidates ?? [];
  const feasible = options.filter(supportsPractice).sort((a, b) =>
    Number(practiceFeasibility(b) === "feasible") - Number(practiceFeasibility(a) === "feasible"));
  const unavailable = options.filter((item) => !supportsPractice(item));
  const activeMission = feasible.find(item => item.responsibility_id === selected);
  const titleFor = (id: string) => {
    const item = job?.analysis.responsibilities[job.responsibility_ids.indexOf(id)];
    return item?.display_title ?? "Workplace responsibility";
  };
  const cards = (list: typeof feasible) => list.map((item) => <label className="mission-choice" key={item.responsibility_id}>
    <Flag aria-hidden="true" /><span><strong>{item.assignment_title ?? titleFor(item.responsibility_id)}</strong>
      <span>{item.decision || item.potential_task}</span><small>{item.deliverable}</small></span>
    <input type="radio" name="responsibility" aria-label={item.assignment_title ?? titleFor(item.responsibility_id)}
      value={item.responsibility_id} checked={selected === item.responsibility_id} onChange={() => choose(item.responsibility_id)} />
  </label>);
  const processing = Boolean(busy && /generat|status|retry/i.test(busy));
  const guidance = [
    "Show me a role you’re curious about. We’ll unpack what you’d actually do.",
    "Bring a piece of work you know well. We’ll look for knowledge you can use on the job.",
    "Pick a mission you’d like to try. Check what you’ll produce and why it matters.",
    brief?.supervisor_brief ?? "Let’s look at what the team needs from you.",
  ][step];
  return <div className="activity-workflow" data-workflow-presentation="storyboard">
    <JourneyProgress active={step} allowed={busy ? -1 : furthest} onVisit={go} />
    {error && <p className="notice" role="alert">{error}</p>}
    <div className="activity-theatre">
      <section className="activity-conversation" aria-label="Activity guide">
        <Character role={processing ? "colleague" : step === 3 ? "supervisor" : "mentor"}
          state={processing ? "working" : step === 3 ? "presenting" : step === 1 ? "thinking" : "pointing"} />
        <div className="activity-dialogue">
          <p className="eyebrow">{processing ? "AI colleague" : step === 3 ? "Supervisor" : "Mentor"}</p>
          <h1 tabIndex={-1} ref={titleRef}>{steps[step]}</h1>
          <p>{processing ? "I’m checking the assignment against your sources." : guidance}</p>
        </div>
      </section>
      <fieldset className="activity-content" disabled={Boolean(busy)} aria-busy={Boolean(busy)}>
        {step === 0 && <section>
          {editingRole ? <form noValidate onSubmit={(event) => onForm(event, "Analysing the role…", saveRole)}>
            <label>Job posting <span className="input-hint">Required · Include the role’s responsibilities and qualifications.</span>
              <textarea name="posting" maxLength={50000} required rows={5}
                placeholder="Paste the job listing here, including the role title, day-to-day duties and qualifications."
                defaultValue={job?.posted?.posting_text} aria-invalid={!!roleErrors.posting_text}
                aria-describedby={roleErrors.posting_text ? "posting-error" : undefined} /></label>
            {roleErrors.posting_text && <p role="alert" id="posting-error">{roleErrors.posting_text}</p>}
            <details className="work-accordion" open={roleErrors.source_url || roleErrors.title || roleErrors.organisation ? true : undefined}><summary>Optional posting details</summary>
              <label>Source URL<input type="url" name="url" placeholder="https://example.com/job-posting"
                defaultValue={job?.posted?.source_url ?? ""} aria-invalid={!!roleErrors.source_url}
                aria-describedby={roleErrors.source_url ? "source-url-error" : undefined} /></label>
              {roleErrors.source_url && <p role="alert" id="source-url-error">{roleErrors.source_url}</p>}
              <label>Job title<input name="title" maxLength={250} defaultValue={job?.posted?.title ?? ""} /></label>
              {roleErrors.title && <p role="alert">{roleErrors.title}</p>}
              <label>Organisation<input name="organisation" maxLength={250} defaultValue={job?.posted?.organisation ?? ""} /></label>
              {roleErrors.organisation && <p role="alert">{roleErrors.organisation}</p>}
            </details>
            <div className="actions"><button className="button">Analyse posting</button>
              {job && <button type="button" className="button button--secondary" onClick={() => editRole(false)}>Cancel</button>}</div>
          </form> : job && <><RoleInsights job={job} />
            {job.posted && job.analysis.responsibilities.some(item => !item.workplace_example) &&
              <button type="button" className="button button--secondary" onClick={() => void run("Updating role insights…", async () => {
                const data = new FormData();
                const posted = job.posted;
                if (!posted) return;
                data.set("posting", posted.posting_text);
                data.set("title", posted.title ?? "");
                data.set("organisation", posted.organisation ?? "");
                data.set("url", posted.source_url ?? "");
                await saveRole(data, true);
              })}>Update role insights</button>}<button className="button button--secondary" onClick={() => editRole(true)}>Edit posting</button></>}
        </section>}
        {step === 1 && <section>
          {editingCourse ? <form onSubmit={(event) => onForm(event, "Extracting coursework evidence…", saveCourse)}>
            <label>Coursework title<input name="title" maxLength={250} required defaultValue={course?.title} /></label>
            <FileUpload />
            <label>Or paste coursework<textarea name="coursework" maxLength={50000} rows={6} /></label>
            <div className="actions"><button className="button">Process coursework</button>
              {course && <button type="button" className="button button--secondary" onClick={() => editCourse(false)}>Cancel</button>}</div>
          </form> : course && <>
            <CourseworkInsights course={course} job={job} missions={options} />
            <label className="insight-group">Your contribution (optional, self-reported)
              <textarea rows={2} maxLength={1000} value={contribution} onChange={(event) => setContribution(event.target.value)} /></label>
            <button className="button button--secondary" onClick={() => editCourse(true)}>Replace coursework</button>
          </>}
        </section>}
        {step === 2 && job && course && <section>
          {!matches && <><h2>Find an assignment you can practise</h2><p>SHIFT uses your coursework as a starting point for the role.</p>
            <button className="button" onClick={() => void run("Finding grounded opportunities…", async () =>
              setMatches(await post<MatchResult>("matches", { job_id: job.id, coursework_id: course.id })))}>Find matches</button></>}
          {matches && <>
            {!feasible.length && <p className="notice">None of these assignments have enough relevant material yet. Review the evidence needed below.</p>}
            <div className="mission-list" role="group" aria-label="Workplace missions">{cards(feasible.slice(0, 3))}</div>
            {activeMission && <MissionDetail candidate={activeMission} />}
            {feasible.length > 3 && <details className="work-accordion"><summary>More feasible assignments</summary>{cards(feasible.slice(3))}</details>}
            {unavailable.length > 0 && <details className="work-accordion"><summary>Opportunities needing more evidence</summary>{unavailable.map((item) =>
              <div className="insight-group" key={item.responsibility_id}><strong>{titleFor(item.responsibility_id)}</strong><p>{item.explanation}</p>
                {item.missing_information.length > 0 && <p>{item.missing_information.join(" · ")}</p>}</div>)}</details>}
            {matches.version !== 3 && !selection && <button className="button button--secondary" onClick={() => void run("Refreshing practice opportunities…", async () =>
              setMatches(await post<MatchResult>("matches?refresh=true", { job_id: job.id, coursework_id: course.id })))}>Update saved missions</button>}
            {feasible.length > 0 && <details className="work-accordion"><summary>Adjust AI assistance estimate</summary><label>Classification override
              <select value={override} onChange={(event) => choose(selected, event.target.value)}>
                <option value="">Use the AI estimate</option>{["ai_capable", "ai_assisted", "human_led", "uncertain"].map((value) =>
                  <option key={value} value={value}>{words(value)}</option>)}</select></label></details>}
          </>}
          {status?.state === "generating" && <p className="notice">Generation is in progress. Check the saved status before retrying.</p>}
          {status?.state === "failed" && <p className="notice" role="alert">Challenge preparation stopped. {words(status.error_code ?? "Try again")}.</p>}
        </section>}
        {step === 3 && brief && <SupervisorBrief brief={brief} coursework={course?.title} />}
      </fieldset>
    </div>
    <div className="activity-actions workflow-actions">
      <div className="actions">
        {step > 0 && <button className="button button--secondary" disabled={Boolean(busy)} onClick={() => go(step - 1)}><ArrowLeft size={16} /> Back</button>}
        <button className="button button--secondary" disabled={Boolean(busy)} onClick={() => void run("Saving setup…", async () => {
          if (contribution !== savedContribution) await remember({ job: job?.id, course: course?.id, selection, contribution: contribution || null });
          router.push("/dashboard");
        })}>Save and exit</button>
      </div>
      {step === 0 && job && !editingRole && <button className="button" disabled={Boolean(busy)} onClick={() => go(1)}>Continue to coursework <ArrowRight size={16} /></button>}
      {step === 1 && course && !editingCourse && <button className="button" disabled={Boolean(busy)} onClick={() => void run("Saving coursework context…", async () => {
        if (contribution !== savedContribution) await remember({ job: job?.id, course: course.id, selection, contribution: contribution || null });
        if (!matches && job) {
          setMatches(await post<MatchResult>("matches", { job_id: job.id, coursework_id: course.id }));
          return;
        }
        go(2);
      })}>{matches ? "Continue to assignments" : "Connect coursework to role"} <ArrowRight size={16} /></button>}
      {step === 2 && (brief ? <button className="button" onClick={() => go(3)}>Open supervisor brief</button> :
        status?.state === "generating" ? <button className="button" disabled={Boolean(busy)} onClick={() => void run("Checking challenge status…", async () =>
          checkStatus(await workflow<Status>(`challenges/${status.id}/status`)))}>Refresh status</button> :
        <button className="button" disabled={Boolean(busy) || !feasible.some((item) => item.responsibility_id === selected)}
          onClick={() => void run("Generating and independently checking the challenge…", () => generate(status?.state === "failed"))}>
          {status?.state === "failed" ? "Retry challenge" : "Generate challenge"}</button>)}
      {step === 3 && status && <button className="button" disabled={Boolean(busy)} onClick={() => void run("Opening your assignment…", async () => {
        const attempt = await post<Attempt>(`challenges/${status.id}/attempts`);
        void query.invalidateQueries({ queryKey: ["dashboard-setup", owner] });
        router.push(`/dashboard/workflow?attempt=${attempt.id}`);
      })}>Start or resume attempt <ArrowRight size={16} /></button>}
    </div>
    {replacesSetup && <p className="notice">Saving a new posting replaces the previous unfinished setup. <Link className="text-link" href="/dashboard/workflow">Resume previous setup</Link></p>}
  </div>;
}
