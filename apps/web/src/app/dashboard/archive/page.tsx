import { ArrowRight, FolderOpen, ScrollText } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SavedSetupCard } from "@/features/workflow/saved-setup";
import { WorkSampleDownload } from "@/features/workflow/work-sample-download";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

type StageRecord = { state: string; review_submitted_at?: string | null; handover_submitted_at?: string | null };

function milestone(attempt: StageRecord) {
  if (attempt.state === "completed") return { progress: 8, next: "Review feedback and your work sample" };
  if (attempt.handover_submitted_at) return { progress: 7, next: "Generate your feedback" };
  if (attempt.state === "review_finalised") return { progress: 6, next: "Write your professional handover" };
  if (attempt.review_submitted_at) return { progress: 5, next: "Write your final deliverable" };
  if (attempt.state === "reviewing") return { progress: 4, next: "Review the AI colleague’s draft" };
  return { progress: 3, next: "Record your independent reasoning" };
}

function first<T>(relation: T | T[] | null | undefined): T | undefined {
  return Array.isArray(relation) ? relation[0] : relation ?? undefined;
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ logout?: string; view?: string }> }) {
  const client = await supabaseServer();
  if (!client) redirect("/account");
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) redirect("/account");
  const owner = data.user.id;
  const { view, logout } = await searchParams;
  const reports = view === "reports";
  const experiences = view === "experiences";
  const overview = !reports && !experiences;
  const recent = client.from("attempts")
    .select("id,state,created_at,review_submitted_at,handover_submitted_at,challenges(title,job_analyses(role_title:analysis->analysis->title->>text,posted_title:analysis->posted->>title,organisation:analysis->analysis->organisation->>text,posted_organisation:analysis->posted->>organisation),coursework(title))")
    .eq("user_id", owner).order("updated_at", { ascending: false });
  const sums = () => client.from("attempts").select("id", { count: "exact", head: true }).eq("user_id", owner);
  const [profile, attempts, active, completed] = await Promise.all([
    client.from("profiles").select("display_name,education_level,academic_discipline").eq("id", owner).maybeSingle(),
    reports ? recent.eq("state", "completed") : experiences ? recent : recent.limit(12),
    overview ? sums().neq("state", "completed") : null,
    overview ? sums().eq("state", "completed") : null,
  ]);
  const records = attempts.data ?? [];
  const latest = records.find((item) => item.state !== "completed");
  const history = overview ? records.filter((item) => item.id !== latest?.id) : records;

  function recordDetails(attempt: typeof records[number]) {
    const challenge = first(attempt.challenges);
    const job = first(challenge?.job_analyses);
    return {
      task: challenge?.title ?? "Workplace experience",
      role: job?.role_title || job?.posted_title,
      organisation: job?.organisation || job?.posted_organisation,
      coursework: first(challenge?.coursework)?.title,
    };
  }

  function experienceCard(attempt: typeof records[number], featured = false) {
    const details = recordDetails(attempt);
    const stage = milestone(attempt);
    const href = `/dashboard/workflow?attempt=${attempt.id}`;
    const finished = attempt.state === "completed";
    return <article key={attempt.id} className={`student-card${featured ? " student-card--featured" : ""}`}>
      <div>
        <p className="eyebrow">{finished ? "Completed exercise" : featured ? "Pick up where you left off" : "In progress"}</p>
        <h3>{details.task}</h3>
        {details.role && <p>{[details.role, details.organisation].filter(Boolean).join(" · ")}</p>}
        {details.coursework && <p className="student-card-course">Coursework · {details.coursework}</p>}
        <p className="student-card-next">{stage.next}</p>
      </div>
      {!finished && <div className="student-card-progress">
        <progress value={stage.progress} max={8} aria-label="Completed workplace milestones" />
        <small>{stage.progress} of 8 milestones complete</small>
      </div>}
      <div className="actions">
        <Link className={featured ? "button" : "button button--secondary"} href={href}>
          {finished ? "Open report" : "Continue experience"} <ArrowRight size={16} aria-hidden="true" />
        </Link>
        {reports && finished && <WorkSampleDownload attempt={attempt.id} />}
      </div>
    </article>;
  }

  return <main id="main" className="shell page student-overview">
    <header className="student-intro">
      <div><p className="eyebrow">Student workspace</p>
        <h1>{reports ? "My Reports" : experiences ? "My Experiences" :
          profile.data?.display_name ? `Welcome, ${profile.data.display_name}` : "Your workspace"}</h1>
        <p>{reports ? "Revisit feedback or take a copy of your completed work." : experiences
          ? "Continue work in progress or revisit a completed exercise."
          : [profile.data?.education_level, profile.data?.academic_discipline].filter(Boolean).join(" · ") || "Practise a real responsibility using work you already know."}</p>
      </div>
      {!reports && <div className="actions"><Link className="button" href="/dashboard?view=projects">Open the peer workspace <ArrowRight size={16} /></Link>
        {overview && !profile.error && !profile.data && <Link className="button button--secondary" href="/dashboard/profile">Set up your profile</Link>}</div>}
    </header>
    {logout === "failed" && <p role="alert">Sign-out failed. Try again.</p>}
    {overview && active?.count != null && completed?.count != null && <dl className="student-counts">
      <div><dt>Active experiences</dt><dd>{active.count}</dd></div>
      <div><dt>Completed experiences</dt><dd>{completed.count}</dd></div>
      <div><dt>Available work samples</dt><dd>{completed.count}</dd></div>
    </dl>}
    {!reports && <div className="student-resume">
      <SavedSetupCard owner={owner} hasAttempts={records.length > 0} />
      {overview && latest && experienceCard(latest, true)}
    </div>}
    {attempts.error ? <p className="notice" role="alert">Your experiences could not be loaded.</p> :
      records.length === 0 ? <section className="student-empty">
        {reports ? <ScrollText size={27} aria-hidden="true" /> : <FolderOpen size={27} aria-hidden="true" />}
        <div><h2>{reports ? "Your work will be here when it’s ready" : "Your experiences will appear here"}</h2>
          <p>{reports ? "Finish an assignment and generate feedback to keep a copy of your work." : "Open a supervisor’s assignment to begin. You can return to it here any time."}</p>
          {reports && <Link className="button button--secondary" href="/dashboard/archive?view=experiences">Browse experiences</Link>}</div>
      </section> : history.length > 0 && <section className="student-history" aria-label={reports ? "Completed reports and work samples" : "Experience history"}>
        {overview && <h2>Recent experiences</h2>}
        {(reports ? [true] : [false, true]).map((finished) => {
          const cards = history.filter((item) => (item.state === "completed") === finished);
          return cards.length > 0 && <section key={String(finished)}>
            {!reports && <h2>{finished ? "Completed" : "In progress"}</h2>}
            <div className="student-card-grid">{cards.map((item) => experienceCard(item))}</div>
          </section>;
        })}
      </section>}
  </main>;
}
