"use client";

import { useState } from "react";
import { BookOpen, Bot, BriefcaseBusiness, Compass, Flag, FolderOpen, Layers3, ScanLine, Target, UserRound } from "lucide-react";
import type { Brief, Candidate, Citation, Course, Job } from "./client";

export const words = (value: string) => value.replaceAll("_", " ");

export function Evidence({ citations }: { citations: Citation[] }) {
  if (!citations.length) return null;
  return <details className="evidence-reference"><summary>{citations.length === 1 ? "View source excerpt" : `View ${citations.length} source excerpts`}</summary>
    {citations.map((item, index) => <blockquote key={`${item.segment_id}:${index}`}>{item.quote}</blockquote>)}
  </details>;
}

function Facts({ title, facts, empty }: { title: string; facts: { text: string; evidence: Citation[] }[]; empty?: string }) {
  if (!facts.length && !empty) return null;
  return <div className="insight-group"><h3>{title}</h3>
    {facts.length ? <ul>{facts.map((fact, index) => <li key={index}>{fact.text}<Evidence citations={fact.evidence} /></li>)}</ul> : <p>{empty}</p>}
  </div>;
}

export function RoleInsights({ job }: { job: Job }) {
  const { analysis } = job;
  const [expanded, setExpanded] = useState(false);
  const duties = expanded ? analysis.responsibilities : analysis.responsibilities.slice(0, 3);
  const listedSkills = [...analysis.required_skills, ...(analysis.education_requirements ?? [])];
  return <div className="role-studio">
    <div className="activity-insights">
      <div className="activity-identity"><BriefcaseBusiness aria-hidden="true" /><div>
        <h2>{analysis.title?.text ?? job.posted?.title ?? "Your role"}</h2>
        {analysis.organisation && <p>{analysis.organisation.text}</p>}
      </div></div>
      <h3>What you’ll do</h3>
      <div className="role-card-grid">
        {duties.map((item, index) => <article className="role-duty" key={job.responsibility_ids[index]}>
          <header><Layers3 aria-hidden="true" /><h4>{item.display_title || `Responsibility ${index + 1}`}</h4>
            <p>{item.student_explanation}</p></header>
          <div className="role-duty-details">
            <dl><div><dt><Bot aria-hidden="true" />AI can help</dt><dd>{item.rationale}</dd></div>
              <div><dt><UserRound aria-hidden="true" />You own</dt><dd>{item.human_judgement}</dd></div>
              {item.workplace_example && <div><dt><Target aria-hidden="true" />Practice example</dt><dd>{item.workplace_example}</dd></div>}
            </dl>
            <Evidence citations={item.responsibility.evidence} />
          </div>
        </article>)}
      </div>
      {analysis.responsibilities.length > 3 && <button type="button" className="button button--secondary"
        aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Show the first three duties" : `Show ${analysis.responsibilities.length - 3} more duties`}
      </button>}
    </div>
    <aside className="role-glance" aria-label="Role at a glance">
      <h3><BriefcaseBusiness aria-hidden="true" />Role at a glance</h3>
      <p>{analysis.summary}</p>
      {listedSkills.length > 0 && <><h4>Employer-stated requirements</h4>
        <ul>{listedSkills.slice(0, 4).map((item, index) => <li key={index}>{item.text}</li>)}</ul></>}
      <p className="role-estimate">{job.classification_notice}</p>
      <details className="activity-disclosure"><summary>Full requirements and posting</summary>
        <Facts title="Required" facts={listedSkills} />
        <Facts title="Preferred" facts={analysis.preferred_skills} />
        <Facts title="Stated deliverables" facts={analysis.stated_deliverables} />
        {job.posted?.posting_text && <p className="source-scroll whitespace-pre-wrap">{job.posted.posting_text}</p>}
      </details>
    </aside>
  </div>;
}

export function CourseworkInsights({ course, job, missions }: { course: Course; job?: Job; missions: Candidate[] }) {
  const { context } = course;
  const knowledge = context.transferable_knowledge ?? [];
  const facts = [...context.findings, ...context.quantitative_observations]
    .filter((item, index, items) => items.findIndex((other) => other.text === item.text) === index);
  const strengths = knowledge.length ? knowledge : facts;
  const role = job?.analysis.title?.text ?? job?.posted?.title;
  const mission = missions.find(supportsPractice);
  return <div className="activity-insights">
    <div className="activity-identity"><BookOpen aria-hidden="true" /><div><h2>{course.title}</h2>
      <p>{context.project_overview ?? context.topic}</p></div></div>
    <dl className="activity-ledger">
      <div><BookOpen aria-hidden="true" /><dt>What you bring</dt><dd>{strengths.slice(0, 2).map(item => item.text).join(" · ") || context.topic}</dd></div>
      <div><BriefcaseBusiness aria-hidden="true" /><dt>Where you’ll use it</dt><dd>{mission?.knowledge_transfer ?? mission?.potential_task ?? (role ? "Find a way to practise this knowledge as a " + role + "." : "Choose a role to find a practice opportunity.")}</dd></div>
      <div><Compass aria-hidden="true" /><dt>What to check next</dt><dd>{context.evidence_gaps?.slice(0, 2).join(" · ") || "Use the mission criteria to see what additional evidence you need."}</dd></div>
      {mission?.learning_goal && <div><Target aria-hidden="true" /><dt>What you’ll practise</dt><dd>{mission.learning_goal}</dd></div>}
    </dl>
    <details className="activity-disclosure"><summary>Project evidence and documented contribution</summary>
      <Facts title="Established findings" facts={facts} />
      <Facts title="Documented contributions" facts={context.individual_contribution ?? []} empty="No individual contribution was documented." />
      <div className="source-scroll">{course.segments.map((segment) => <details className="activity-disclosure" key={segment.id}>
        <summary>{segment.location}</summary><p className="whitespace-pre-wrap">{segment.text}</p></details>)}</div>
    </details>
  </div>;
}

export function practiceFeasibility(candidate: Candidate) {
  return candidate.practice_feasibility ?? (candidate.suitability === "strong" ? "feasible"
    : candidate.suitability === "partial" ? "feasible_with_limits" : "unavailable");
}

export function supportsPractice(candidate: Candidate) {
  return practiceFeasibility(candidate) !== "unavailable";
}

export function MissionDetail({ candidate }: { candidate: Candidate }) {
  return <div className="mission-focus">
    {candidate.decision && <><strong>The situation</strong><p>{candidate.potential_task}</p></>}
    {candidate.learning_goal && <><strong>What you’ll practise</strong><p>{candidate.learning_goal}</p></>}
    <details className="activity-disclosure"><summary>Mission evidence and open questions</summary>
    {candidate.explanation && <p>{candidate.explanation}</p>}
    {candidate.missing_information.length > 0 && <p>Open questions: {candidate.missing_information.join(" · ")}</p>}
    <Evidence citations={candidate.evidence} />
    </details></div>;
}

export function SupervisorBrief({ brief, coursework }: { brief: Brief; coursework?: string }) {
  return <div className="activity-insights">
    <div className="activity-identity"><Flag aria-hidden="true" /><div>
      <h2>{brief.title}</h2><p>Simulated workplace assignment · {brief.audience}</p></div></div>
    <dl className="activity-ledger">
      <div><Target aria-hidden="true" /><dt>Your objective</dt><dd>{brief.objective}</dd></div>
      {brief.decision && <div><Compass aria-hidden="true" /><dt>Your decision</dt><dd>{brief.decision}</dd></div>}
      <div><FolderOpen aria-hidden="true" /><dt>Available to you</dt><dd>{coursework ?? "Coursework"} and the excerpts below</dd></div>
      <div><ScanLine aria-hidden="true" /><dt>What you’ll deliver</dt><dd>{brief.deliverable}</dd></div>
    </dl>
    <p>{brief.scenario}</p>
    <div className="brief-success"><strong>Include in your deliverable</strong>
      <ul>{brief.completion_criteria.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
    {!!brief.simulated_resources?.length && <details className="activity-disclosure"><summary>Simulated workplace resources</summary>
      <ul>{brief.simulated_resources.map((item, index) => <li key={index}>{item}</li>)}</ul></details>}
    <details className="activity-disclosure"><summary>Constraints</summary>
      <ul>{brief.constraints.map((item, index) => <li key={index}>{item}</li>)}</ul></details>
    <Evidence citations={brief.evidence} />
  </div>;
}
