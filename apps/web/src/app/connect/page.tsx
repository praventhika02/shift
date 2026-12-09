"use client";
import Link from "next/link";
import { useEffect } from "react";
import { PublicHeader } from "@/components/public-header";

export default function Invitation() {
  useEffect(() => {
    const token = window.location.hash.slice(1);
    if (/^[A-Za-z0-9_-]{43}$/.test(token)) {
      sessionStorage.setItem("shift-peer-invite", token);
      window.history.replaceState(null, "", "/connect");
    }
  }, []);
  return <><PublicHeader /><main id="main" className="shell page">
    <section className="panel"><p className="eyebrow">SHIFT invitation</p><h1>Exchange expertise</h1>
      <p>Open Connections after signing in. Choose a project and review what you’re sharing before accepting.</p>
      <div className="actions">
        <Link className="button" href="/dashboard?view=connect">Open Connections</Link>
        <Link className="button button--secondary" href="/account">Sign in or register</Link>
      </div>
    </section>
  </main></>;
}
