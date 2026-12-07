import { redirect } from "next/navigation";
import { AccountForm } from "@/features/account/forms";
import { supabaseServer } from "@/lib/supabase";

export default async function AccountPage({ searchParams }: {
  searchParams: Promise<{ confirmation?: string }>;
}) {
  const supabase = await supabaseServer();
  const { confirmation } = await searchParams;
  const auth = await supabase?.auth.getUser();
  if (auth?.data.user) redirect("/dashboard");
  return (
    <main id="main" className="shell page">
      <h1>Your SHIFT account</h1>
      {confirmation === "failed" && <p role="alert">The confirmation link could not be verified.</p>}
      {supabase ? <AccountForm /> : <p>Connect a Supabase project to enable account access.</p>}
    </main>
  );
}
