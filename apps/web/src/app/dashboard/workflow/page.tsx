import { redirect } from "next/navigation";
import { Workspace } from "@/features/workflow/workspace";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export default async function WorkflowPage() {
  const supabase = await supabaseServer();
  const auth = await supabase?.auth.getUser();
  if (!auth?.data.user) redirect("/account");
  return (
    <main id="main" className="shell page">
      <h1>AI development workspace</h1>
      <Workspace owner={auth.data.user.id} />
    </main>
  );
}
