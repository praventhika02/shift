"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Layers } from "lucide-react";
import Link from "next/link";
import { workflow, type Course, type Job, type SavedSetup } from "./client";

export function SavedSetupCard({ owner, hasAttempts }: { owner: string; hasAttempts: boolean }) {
  const cursor = useQuery({ queryKey: ["dashboard-setup", owner], queryFn: async () => {
    const saved = await workflow<SavedSetup>("experience-cursor");
    if (saved.attempt || (!saved.job && !saved.course)) return { saved };
    const [job, course] = await Promise.allSettled([
      saved.job ? workflow<Job>(`job-analyses/${saved.job}`) : Promise.resolve(undefined),
      saved.course ? workflow<Course>(`coursework/${saved.course}`) : Promise.resolve(undefined),
    ]);
    return { saved, role: job.status === "fulfilled" ? job.value : undefined,
      project: course.status === "fulfilled" ? course.value : undefined };
  } });
  if (cursor.isPending) return <p className="workspace-surface" role="status">Checking for an unfinished setup…</p>;
  if (cursor.isError) return <div className="workspace-surface" role="alert">
    <p>Saved setup status is unavailable.</p><button className="button button--secondary" onClick={() => void cursor.refetch()}>Check again</button>
  </div>;
  const { saved, role, project } = cursor.data;
  if ((!saved.job && !saved.course) || saved.attempt) return hasAttempts ? null :
    <section className="workspace-surface"><h2>Start with a role that interests you</h2>
      <p>Bring a job posting and one piece of coursework to find a workplace assignment.</p>
      <Link className="button button--secondary" href="/dashboard/workflow?setup=new">Explore a role <ArrowRight size={16} /></Link>
    </section>;
  const next = saved.challenge?.state === "verified" ? "Read your supervisor’s brief" :
    saved.selection ? "Continue preparing your assignment" : saved.course ? "Choose an assignment" : "Connect your coursework";
  const progress = saved.challenge?.state === "verified" ? 3 : Number(Boolean(saved.job)) + Number(Boolean(saved.course));
  return <section className="student-card student-card--featured saved-setup-card">
    <div><p className="eyebrow"><Layers size={15} aria-hidden="true" /> Saved setup</p><h2>{next}</h2>
      {role && <p>{[role.analysis.title?.text ?? role.posted?.title, role.analysis.organisation?.text ?? role.posted?.organisation].filter(Boolean).join(" · ")}</p>}
      {project && <p className="student-card-course">Coursework · {project.title}</p>}</div>
    <div className="student-card-progress"><progress value={progress} max={8} aria-label="Completed workplace milestones" />
      <small>{progress} of 8 milestones complete</small></div>
    <Link className="button" href="/dashboard/workflow">Continue saved setup <ArrowRight size={16} /></Link>
  </section>;
}
