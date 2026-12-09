"use client";
import { ClipboardList, FolderOpen, Handshake, LayoutGrid, MessageCircle, Mic, ScrollText, Settings } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

const items = [
  ["Overview", "overview", LayoutGrid], ["My Projects", "projects", FolderOpen],
  ["Connections", "connect", Handshake], ["My Exchanges", "exchanges", MessageCircle],
  ["Practical Tasks", "tasks", ClipboardList], ["Pitch Studio", "pitch", Mic],
  ["Growth Reports", "reports", ScrollText], ["Settings", "profile", Settings],
] as const;

export function StudentNavigation() {
  const current = useSearchParams().get("view") || "overview";
  return <nav className="app-nav" aria-label="Student navigation">
    {items.map(([label,view,Icon]) =>
      <Link key={view} href={view === "overview" ? "/dashboard" : "/dashboard?view=" + view}
        aria-current={view === current ? "page" : undefined}><Icon size={17} aria-hidden="true" />{label}</Link>)}
  </nav>;
}
