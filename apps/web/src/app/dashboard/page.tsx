import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PeerWorkspace } from "@/features/peer/workspace";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const supabase = await supabaseServer();
  const auth = await supabase?.auth.getUser();
  if (!auth?.data.user) redirect("/account");
  return <main id="main" className="shell page"><Suspense fallback={<p role="status">Opening workspace…</p>}>
    <PeerWorkspace owner={auth.data.user.id} />
  </Suspense></main>;
}
