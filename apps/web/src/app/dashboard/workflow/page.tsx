import Link from "next/link";
import { redirect } from "next/navigation";
import { StudentExperience } from "@/features/workflow/experience";
import { Workspace } from "@/features/workflow/workspace";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export default async function WorkflowPage({ searchParams }: {
  searchParams: Promise<{ attempt?: string }>;
}) {
  const supabase = await supabaseServer();
  const auth = await supabase?.auth.getUser();
  if (!auth?.data.user) redirect("/account");
  const { attempt } = await searchParams;
  if (attempt && !/^[a-fA-F0-9-]{36}$/.test(attempt)) redirect("/dashboard");
  const owner = auth.data.user.id;
  return (
    <main id="main" className="shell page">
      <Link className="text-link mb-4 inline-block" href="/dashboard">Back to workspace</Link>
      {attempt ? <StudentExperience key={`${owner}:${attempt}`} attempt={attempt} owner={owner} /> : <>
        <h1>Start a workplace experience</h1>
        <Workspace owner={owner} />
      </>}
    </main>
  );
}
