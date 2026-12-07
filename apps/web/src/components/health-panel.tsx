"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, CheckCircle2, CircleAlert, RotateCcw } from "lucide-react";
import { motion } from "motion/react";
import { ApiError, getHealth } from "@/lib/api";

export function HealthPanel() {
  const health = useQuery({
    queryKey: ["api-health"],
    queryFn: ({ signal }) => getHealth(signal),
  });
  const Icon = health.isFetching ? Activity : health.isError ? CircleAlert : CheckCircle2;
  return (
    <motion.section className="status-panel" aria-labelledby="health-title" layout>
      <div className="status-icon"><Icon aria-hidden="true" size={22} /></div>
      <div className="status-content">
        <h2 id="health-title">API process health</h2>
        <p role="status" aria-live="polite">
          {health.isFetching ? "Checking API…" : health.isError ? health.error.message : "SHIFT API is responding"}
          {!health.isFetching && health.error instanceof ApiError && health.error.requestId
            ? <small>Request ID {health.error.requestId}</small> : null}
        </p>
      </div>
      <button className="icon-button" type="button" aria-label="Check API again"
        disabled={health.isFetching} onClick={() => void health.refetch()}>
        <RotateCcw aria-hidden="true" size={18} />
      </button>
    </motion.section>
  );
}
