"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase";
import { credentialsSchema, profileSchema } from "./validation";

export async function authenticate(mode: "login" | "register", input: unknown) {
  if (mode !== "login" && mode !== "register") return "Invalid account action.";
  const result = credentialsSchema.safeParse(input);
  if (!result.success) return "Check your email and password.";
  const supabase = await supabaseServer();
  if (!supabase) return "Supabase authentication is not configured.";
  if (mode === "register") {
    const { data, error } = await supabase.auth.signUp(result.data);
    if (error) return "Could not register. Check your details and try again.";
    if (!data.session) return "Check your email for a confirmation link.";
  } else {
    const { error } = await supabase.auth.signInWithPassword(result.data);
    if (error) return "Could not sign in. Check your details and confirm your email.";
  }
  return null;
}

export async function logout() {
  const supabase = await supabaseServer();
  const result = await supabase?.auth.signOut({ scope: "local" });
  if (result?.error) redirect("/dashboard?logout=failed");
  redirect("/account");
}

export async function saveProfile(_: string, data: FormData) {
  const result = profileSchema.safeParse({
    display_name: data.get("display_name"),
    education_level: data.get("education_level"),
    academic_discipline: data.get("academic_discipline"),
    career_interests: data.get("career_interests"),
  });
  if (!result.success) return "Complete each profile field within the specified limits.";
  const supabase = await supabaseServer();
  if (!supabase) return "Supabase authentication is not configured.";
  const { data: identity, error: authError } = await supabase.auth.getUser();
  if (authError || !identity.user) redirect("/account");
  const { error } = await supabase.from("profiles").upsert({
    id: identity.user.id,
    ...result.data,
  });
  if (error) return "Could not save your profile. Try again.";
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/profile");
  revalidatePath("/");
  return "Profile saved.";
}
