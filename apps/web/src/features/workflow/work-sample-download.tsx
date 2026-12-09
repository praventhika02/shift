"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { workflow } from "./client";

interface ReportFile {
  experience: { role: string; coursework_title: string; deliverable: string | null; handover: string | null;
    brief: { title: string; objective: string }; };
  metrics: { detected: number; missed: number; false_alarms: number; correct_accepted: number };
  feedback: { improvements: string[]; practice: string[] };
}

export function WorkSampleDownload({ attempt }: { attempt: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const { experience, metrics, feedback } = await workflow<ReportFile>(`attempts/${attempt}/report`);
      const content = [
        "SHIFT · Workplace work sample", "Simulated workplace exercise", "",
        experience.brief.title, `Role: ${experience.role}`, `Coursework: ${experience.coursework_title}`,
        `Objective: ${experience.brief.objective}`, "", "Final deliverable", experience.deliverable ?? "",
        "", "Written handover", experience.handover ?? "", "Review outcomes",
        `Detected: ${metrics.detected} · Missed: ${metrics.missed} · False alarms: ${metrics.false_alarms} · Correct acceptances: ${metrics.correct_accepted}`,
        "", "Improvement actions", ...feedback.improvements, "", "Follow-up practice", ...feedback.practice,
      ].join("\n");
      const href = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = "shift-work-sample.txt";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your work sample could not be downloaded. Try again.");
    } finally { setPending(false); }
  }

  return <div><button type="button" className="button button--secondary" disabled={pending} onClick={() => void download()}>
    <Download size={16} />{pending ? "Preparing download…" : "Download work sample"}
  </button>{error && <p role="alert">{error}</p>}</div>;
}
