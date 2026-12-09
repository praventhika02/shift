import { redirect } from "next/navigation";
import { StudentExperience } from "@/features/workflow/experience";
import { Workspace } from "@/features/workflow/workspace";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export default async function WorkflowPage({ searchParams }: {
  searchParams: Promise<{ attempt?: string; setup?: string }>;
}) {
  const supabase = await supabaseServer();
  const auth = await supabase?.auth.getUser();
  if (!auth?.data.user) redirect("/account");
  const { attempt, setup } = await searchParams;
  if (attempt && !/^[a-fA-F0-9-]{36}$/.test(attempt)) redirect("/dashboard");
  const owner = auth.data.user.id;
  return (
    <main id="main" className="shell page">
      {attempt ? <StudentExperience key={`${owner}:${attempt}`} attempt={attempt} owner={owner} />
        : <Workspace key={setup === "new" ? "new" : "resume"} owner={owner} fresh={setup === "new"} />}
    </main>
  );
}
