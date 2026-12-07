export type Citation = { segment_id: string; quote: string };
type Fact = { text: string; evidence: Citation[] };
export type Responsibility = {
  responsibility: Fact; classification: string; rationale: string; limitations: string;
  human_judgement: string; student_explanation: string; competencies: string[];
};
export type Job = {
  id: string; responsibility_ids: string[]; classification_notice: string; framework: string;
  analysis: { title: Fact | null; organisation: Fact | null; industry_estimate: string | null;
    summary: string; responsibilities: Responsibility[]; required_skills: Fact[]; preferred_skills: Fact[];
    stated_deliverables: Fact[] };
};
export type Course = {
  id: string; title: string; context: { topic: string; findings: Fact[]; quantitative_observations: Fact[] };
  segments: { id: string; location: string; text: string }[];
};
export type Candidate = {
  responsibility_id: string; suitability: "strong" | "partial" | "insufficient";
  potential_task: string | null; deliverable: string | null; explanation: string;
  evidence: Citation[]; transferable_knowledge: string[]; missing_information: string[];
};
export type Brief = {
  title: string; scenario: string; supervisor_brief: string; objective: string; audience: string;
  deliverable: string; constraints: string[]; evidence: Citation[];
  reasoning_questions: string[]; completion_criteria: string[];
};
export type Status = { id: string; state: "generating" | "verified" | "failed"; error_code: string | null };
export type Attempt = { id: string; challenge_id: string; state: string };
export type Statement = { id: string; section: string; text: string; evidence: Citation[] };
export type Selection = {
  job_id: string; coursework_id: string; responsibility_id: string;
  idempotency_key: string; classification_override: string | null;
};

export async function workflow<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`/api/workflow/${path}`, { ...options, cache: "no-store" });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const message = payload?.error?.message ?? "The workflow request could not be completed.";
    const requestId = payload?.error?.request_id ?? res.headers.get("X-Request-ID");
    throw new Error(requestId ? `${message} Request ID ${requestId}` : message);
  }
  return payload as T;
}

export function post<T>(path: string, body?: unknown) {
  return workflow<T>(path, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
