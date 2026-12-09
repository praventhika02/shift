import Link from "next/link";
import { redirect } from "next/navigation";
import { ProfileForm } from "@/features/account/forms";
import { supabaseServer } from "@/lib/supabase";

export default async function ProfilePage() {
  const client = await supabaseServer();
  if (!client) redirect("/account");
  const { data } = await client.auth.getUser();
  if (!data.user) redirect("/account");
  const profile = await client.from("profiles").select("display_name,education_level,academic_discipline,career_interests")
    .eq("id", data.user.id).maybeSingle();
  return <main id="main" className="shell page student-settings">
    <header className="student-intro"><div><p className="eyebrow">Settings</p><h1>Student profile</h1>
      <p>Update the information SHIFT uses to tailor workplace practice.</p></div></header>
    <section className="workspace-surface">
      {profile.error ? <p role="alert">Your profile could not be loaded.</p> : <ProfileForm profile={profile.data} />}
      <Link className="text-link" href="/dashboard">Back to workspace</Link>
    </section>
  </main>;
}
