export type Citation = { segment_id: string; quote: string };
type Fact = { text: string; evidence: Citation[] };
export type Responsibility = {
  responsibility: Fact; classification: string; rationale: string; limitations: string;
  display_title?: string | null; workplace_example?: string | null; human_judgement: string; student_explanation: string; competencies: string[];
};
export type Job = {
  id: string; posted?: { posting_text: string; title?: string | null; organisation?: string | null; source_url?: string | null }; responsibility_ids: string[]; classification_notice: string; framework: string;
  analysis: { title: Fact | null; organisation: Fact | null; industry_estimate: string | null;
    summary: string; responsibilities: Responsibility[]; required_skills: Fact[]; preferred_skills: Fact[];
    education_requirements?: Fact[]; stated_deliverables: Fact[] };
};
export type Course = {
  id: string; title: string; context: { topic: string; findings: Fact[]; quantitative_observations: Fact[];
    project_overview?: string | null; project_claims?: Fact[]; individual_contribution?: Fact[];
    evidence_gaps?: string[]; transferable_knowledge?: Fact[] };
  segments: { id: string; location: string; text: string }[];
};
export type Candidate = {
  responsibility_id: string; suitability: "strong" | "partial" | "insufficient";
  assignment_title?: string | null; decision?: string | null; learning_goal?: string | null;
  knowledge_transfer?: string | null; existing_evidence?: string | null;
  practice_feasibility?: "feasible" | "feasible_with_limits" | "unavailable" | null;
  potential_task: string | null; deliverable: string | null; explanation: string;
  evidence: Citation[]; transferable_knowledge: string[]; missing_information: string[];
};
export type Brief = {
  title: string; scenario: string; supervisor_brief: string; decision?: string | null; objective: string; audience: string;
  deliverable: string; constraints: string[]; evidence: Citation[];
  simulated_resources?: string[]; reasoning_questions: string[]; completion_criteria: string[];
};
export type Status = { id: string; state: "generating" | "verified" | "failed"; error_code: string | null };
export type Attempt = { id: string; challenge_id: string; state: string };
export type Statement = { id: string; section: string; text: string; evidence: Citation[] };
export type Selection = {
  job_id: string; coursework_id: string; responsibility_id: string;
  idempotency_key: string; classification_override: string | null;
};

export type SavedSetup = {
  job?: string | null; course?: string | null; selection?: Selection | null;
  contribution?: string | null; challenge?: Status | null; attempt?: string | null;
};
export type MatchResult = { candidates: Candidate[]; version?: number | null };

export class WorkflowError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | undefined,
    readonly fields: Record<string, string> = {},
  ) { super(message); }
}

export async function workflow<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`/api/workflow/${path}`, { ...options, cache: "no-store" });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const message = payload?.error?.message ?? "The workflow request could not be completed.";
    const requestId = payload?.error?.request_id ?? res.headers.get("X-Request-ID");
    throw new WorkflowError(requestId ? `${message} Request ID ${requestId}` : message,
      res.status, payload?.error?.code, payload?.error?.fields);
  }
  return payload as T;
}

export function post<T>(path: string, body?: unknown) {
  return workflow<T>(path, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
