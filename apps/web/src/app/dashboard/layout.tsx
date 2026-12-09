import { UserRound } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { StudentNavigation } from "@/components/student-navigation";
import { logout } from "@/features/account/actions";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <div className="app-shell">
    <header className="app-header">
      <Link href="/dashboard" className="wordmark" aria-label="SHIFT workspace">shift<span>.</span></Link>
      <details className="profile-menu">
        <summary><UserRound size={16} aria-hidden="true" /> Profile</summary>
        <div className="profile-menu-items">
          <Link className="text-link" href="/dashboard?view=profile">Edit profile</Link>
          <form action={logout}><button className="button button--secondary">Sign out</button></form>
        </div>
      </details>
    </header>
    <aside className="app-sidebar"><Suspense><StudentNavigation /></Suspense></aside>
    <div className="app-content">{children}</div>
  </div>;
}
