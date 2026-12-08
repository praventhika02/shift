import { ArrowRight } from "lucide-react";
import { Character } from "@/components/character";
import Link from "next/link";
import { redirect } from "next/navigation";
import { logout } from "@/features/account/actions";
import { ProfileForm } from "@/features/account/forms";
import { supabaseServer } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: {
  searchParams: Promise<{ logout?: string }>;
}) {
  const client = await supabaseServer();
  if (!client) redirect("/account");
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) redirect("/account");
  const owner = data.user.id;
  const [profile, attempts, params] = await Promise.all([
    client.from("profiles").select("display_name,education_level,academic_discipline,career_interests")
      .eq("id", owner).maybeSingle(),
    client.from("attempts").select("id,state,created_at,challenges(title)").eq("user_id", owner)
      .order("created_at", { ascending: false }).limit(20),
    searchParams,
  ]);
  const records = attempts.data ?? [];
  return (
    <main id="main" className="shell page">
      <section className="dashboard-hero">
        <div><p className="eyebrow">Student workspace</p>
          <h1>{profile.data?.display_name ? `Welcome, ${profile.data.display_name}` : "Your workspace"}</h1>
          <p>{[profile.data?.education_level, profile.data?.academic_discipline].filter(Boolean).join(" · ") || "Start with a role you’re curious about."}</p>
          <div className="actions mt-4"><Link className="button" href="/dashboard/workflow">Start a new experience <ArrowRight size={17} /></Link>
            <a className="button button--secondary" href="#profile-title">Edit profile</a></div>
        </div>
        <Character role="mentor" state={records.length ? "encouragement" : "pointing"}/>
      </section>
      <div className="dashboard-grid">
        <section className="panel" aria-labelledby="experience-title">
          <h2 id="experience-title">Recent experiences</h2>
          {attempts.error ? <p role="alert">Your experiences could not be loaded.</p> :
            records.length === 0 ? <p>No saved experiences yet. Explore a real job posting and bring a piece of coursework to get started.</p> :
              [false, true].map((completed) => {
                const items = records.filter((attempt) => (attempt.state === "completed") === completed);
                return items.length > 0 && <div className="experience-list" key={String(completed)}>
                  <h3>{completed ? "Completed experiences" : "In progress"}</h3>
                  {items.map((attempt) => {
                    const challenge = Array.isArray(attempt.challenges) ? attempt.challenges[0] : attempt.challenges;
                    return <Link key={attempt.id} href={`/dashboard/workflow?attempt=${attempt.id}`}>
                      <span><strong>{challenge?.title ?? "Workplace experience"}</strong>
                      <small>{completed ? "Open report" : "Continue experience"}</small></span><ArrowRight size={17} aria-hidden="true" />
                    </Link>;
                  })}
                </div>;
              })}
        </section>
        <section className="panel" aria-labelledby="profile-title">
          <h2 id="profile-title">Student profile</h2>
          {profile.error ? <p role="alert">Your profile could not be loaded.</p> : <ProfileForm profile={profile.data} />}
          <form action={logout}>
            {params.logout === "failed" && <p role="alert">Sign-out failed. Try again.</p>}
            <button className="button button--secondary">Sign out</button>
          </form>
        </section>
      </div>
    </main>
  );
}
