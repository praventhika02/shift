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
  return (
    <main id="main" className="shell page">
      <h1>{profile.data?.display_name ? `Welcome, ${profile.data.display_name}` : "Your workspace"}</h1>
      <Link className="text-link" href="/dashboard/workflow">Start a new experience</Link>
      <section aria-labelledby="profile-title">
        <h2 id="profile-title">Student profile</h2>
        {profile.error ? <p role="alert">Your profile could not be loaded.</p> : <ProfileForm profile={profile.data} />}
      </section>
      <section aria-labelledby="experience-title">
        <h2 id="experience-title">Recent experiences</h2>
        {attempts.error ? <p role="alert">Your experiences could not be loaded.</p>
          : attempts.data.length === 0 ? <p>No saved experiences yet.</p>
            : <ul>{attempts.data.map((attempt) => {
              const challenge = Array.isArray(attempt.challenges) ? attempt.challenges[0] : attempt.challenges;
              return <li key={attempt.id}>
                <Link className="text-link" href={`/dashboard/workflow?attempt=${attempt.id}`}>
                  {attempt.state === "completed" ? "Open report" : "Continue experience"}:
                  {" "}{challenge?.title ?? "Workplace experience"}
                </Link>
              </li>;
            })}</ul>}
      </section>
      <form action={logout}>
        {params.logout === "failed" && <p role="alert">Sign-out failed. Try again.</p>}
        <button className="button">Sign out</button>
      </form>
    </main>
  );
}
