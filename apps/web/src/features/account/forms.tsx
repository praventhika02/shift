"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { authenticate, saveProfile } from "./actions";
import { credentialsSchema, profileSchema } from "./validation";

export function AccountForm() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [status, setStatus] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } =
    useForm<z.infer<typeof credentialsSchema>>({ resolver: zodResolver(credentialsSchema) });
  return (
    <>
      <form noValidate onSubmit={handleSubmit(async (values) => {
        setStatus("");
        try {
          const message = await authenticate(mode, values);
          if (message) setStatus(message);
          else router.replace("/dashboard");
        } catch {
          setStatus("The account service could not complete the request.");
        }
      })}>
        <label>Email<input type="email" autoComplete="email" aria-invalid={!!errors.email}
          aria-describedby={errors.email ? "email-error" : undefined} {...register("email")} /></label>
        {errors.email && <p id="email-error">Enter a valid email address.</p>}
        <label>Password<input type="password" aria-invalid={!!errors.password}
          aria-describedby={errors.password ? "password-error" : undefined}
          autoComplete={mode === "register" ? "new-password" : "current-password"} {...register("password")} /></label>
        {errors.password && <p id="password-error">{errors.password.message}</p>}
        <button className="button" disabled={isSubmitting}>
          {mode === "register" ? "Create account" : "Sign in"}
        </button>
        <p role="status">{status}</p>
      </form>
      <button className="text-link" type="button" disabled={isSubmitting} onClick={() => {
        setMode(mode === "login" ? "register" : "login");
        setStatus("");
      }}>{mode === "login" ? "Create an account" : "Back to sign in"}</button>
    </>
  );
}

const fields = [
  { name: "display_name", label: "Name", maxLength: 100 },
  { name: "education_level", label: "Education level", maxLength: 100 },
  { name: "academic_discipline", label: "Academic discipline", maxLength: 120 },
  { name: "career_interests", label: "Career interests", maxLength: 500 },
] as const;

export function ProfileForm({ profile }: { profile: z.infer<typeof profileSchema> | null }) {
  const [status, action, pending] = useActionState(saveProfile, "");
  return (
    <form action={action}>
      {fields.map(({ name, label, maxLength }) => (
        <label key={name}>{label}
          <input name={name} defaultValue={profile?.[name]} maxLength={maxLength} required />
        </label>
      ))}
      <button className="button" disabled={pending}>Save profile</button>
      <p role="status">{pending ? "Saving…" : status}</p>
    </form>
  );
}
