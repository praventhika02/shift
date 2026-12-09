import { PublicHeader } from "@/components/public-header";
import { Character } from "@/components/character";
import { redirect } from "next/navigation";
import { AccountForm } from "@/features/account/forms";
import { supabaseServer } from "@/lib/supabase";

export default async function AccountPage({ searchParams }: {
  searchParams: Promise<{ confirmation?: string; mode?: string }>;
}) {
  const supabase = await supabaseServer();
  const { confirmation, mode } = await searchParams;
  const auth = await supabase?.auth.getUser();
  if (auth?.data.user) redirect("/dashboard");
  return (
    <><PublicHeader /><main id="main" className="shell page auth-grid">
      <div className="auth-art"><Character role="mentor" state="welcome" /><p>Turn what you know into what you can do.</p></div>
      <section className="panel"><p className="eyebrow">Your workspace</p>
      <h1>Your SHIFT account</h1>
      {confirmation === "failed" && <p role="alert">The confirmation link could not be verified.</p>}
      {supabase ? <AccountForm initialMode={mode === "register" ? "register" : "login"} /> : <p>Connect a Supabase project to enable account access.</p>}
      </section>
    </main></>
  );
}
