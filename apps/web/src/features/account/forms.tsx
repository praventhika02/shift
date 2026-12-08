"use client";

import { Eye, EyeOff } from "lucide-react";
import { Character } from "@/components/character";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { authenticate, saveProfile } from "./actions";
import { credentialsSchema, profileSchema } from "./validation";

export function AccountForm({ initialMode = "login" }: { initialMode?: "login" | "register" }) {
  const router = useRouter();
  const [mode, setMode] = useState(initialMode);
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } =
    useForm<z.infer<typeof credentialsSchema>>({ resolver: zodResolver(credentialsSchema) });
  return (
    <>
      <div className="form-switch" role="group" aria-label="Account action">
        {(["login", "register"] as const).map((choice) => <button key={choice} type="button" className="button button--secondary" aria-pressed={mode === choice} disabled={isSubmitting} onClick={() => { setMode(choice); setStatus(""); setVisible(false); }}>{choice === "login" ? "Sign in" : "Create an account"}</button>)}
      </div>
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
        <div className="password-row"><label>Password<input type={visible ? "text" : "password"} aria-invalid={!!errors.password}
          aria-describedby={errors.password ? "password-error" : undefined}
          autoComplete={mode === "register" ? "new-password" : "current-password"} {...register("password")} /></label>
        <button type="button" className="icon-button" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={20}/> : <Eye size={20}/>}</button></div>
        {errors.password && <p id="password-error">{errors.password.message}</p>}
        <button className="button" disabled={isSubmitting}>
          {isSubmitting ? "Please wait…" : mode === "register" ? "Create account" : "Sign in"}
        </button>
        <p role="status">{status}</p>
      </form>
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
  const [step, setStep] = useState(profile?.display_name ? 2 : 0);
  return (
    <form action={action}>
      {!profile?.display_name && <><Character role="mentor" state={pending ? "thinking" : step ? "encouragement" : "pointing"} /><p className="eyebrow">Profile · Step {Math.min(step + 1, 2)} of 2</p></>}
      {fields.map(({ name, label, maxLength }, index) => (
        <label key={name} hidden={step < 2 && Math.floor(index / 2) !== step}>{label}
          <input name={name} defaultValue={profile?.[name]} maxLength={maxLength} required />
        </label>
      ))}
      {step === 0 ? <button type="button" className="button" onClick={(event) => {
        const inputs = event.currentTarget.form?.querySelectorAll<HTMLInputElement>("label:not([hidden]) input");
        if (inputs && Array.from(inputs).every((input) => input.reportValidity())) setStep(1);
      }}>Continue</button> : <div className="actions">
        {step === 1 && <button type="button" className="button button--secondary" onClick={() => setStep(0)}>Back</button>}
        <button className="button" disabled={pending}>Save profile</button>
      </div>}
      <p role="status">{pending ? "Saving…" : status}</p>
    </form>
  );
}
