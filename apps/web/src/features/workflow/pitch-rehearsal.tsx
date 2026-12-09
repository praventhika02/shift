"use client";

import { useEffect, useRef, useState } from "react";

export function PitchRehearsal({ onRecorded }: { onRecorded?: (clip: Blob) => void } = {}) {
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(false);
  const playback = useRef("");
  const [url, setUrl] = useState("");
  const [state, setState] = useState<"idle" | "requesting" | "recording">("idle");
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (state !== "recording") return;
    const start = Date.now();
    const clock = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(clock);
  }, [state]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
      if (playback.current) URL.revokeObjectURL(playback.current);
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  async function record() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Recording is unavailable in this browser. You can submit the written pitch below.");
      return;
    }
    setElapsed(0);
    setState("requesting");
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        input.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = input;
      const capture = new MediaRecorder(input);
      recorder.current = capture;
      const parts: Blob[] = [];
      capture.ondataavailable = ({ data }) => { if (data.size) parts.push(data); };
      capture.onstop = () => {
        clearTimeout(timer.current);
        input.getTracks().forEach((track) => track.stop());
        if (!mounted.current) return;
        setState("idle");
        if (parts.length) {
          if (playback.current) URL.revokeObjectURL(playback.current);
          const clip = new Blob(parts, { type: capture.mimeType });
          playback.current = URL.createObjectURL(clip);
          onRecorded?.(clip);
          setUrl(playback.current);
        }
        else setError("No audio was captured. Try again or continue with the written pitch.");
      };
      capture.start();
      timer.current = setTimeout(() => { if (capture.state === "recording") capture.stop(); }, 120_000);
      setState("recording");
    } catch {
      stream.current?.getTracks().forEach((track) => track.stop());
      if (!mounted.current) return;
      setState("idle");
      setError("Couldn’t access the microphone. Check browser permissions or use the written pitch.");
    }
  }

  return <details className="work-accordion pitch-rehearsal">
    <summary>Rehearse aloud</summary>
    <p>Record and listen back here. Your clip stays in this tab. Submit a written pitch for feedback.</p>
    {state === "recording"
      ? <button type="button" className="button button--secondary" onClick={() => recorder.current?.stop()}>Stop recording</button>
      : <button type="button" className="button button--secondary" disabled={state === "requesting"} onClick={() => void record()}>
        {state === "requesting" ? "Waiting for microphone…" : url ? "Record again" : "Record rehearsal"}
      </button>}
    {url && state === "idle" && <audio controls src={url} aria-label="Play your rehearsal" />}
    {state === "recording" && <p role="status">Recording · {elapsed}s / 120s</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
