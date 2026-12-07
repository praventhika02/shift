import { z } from "zod";

export const credentialsSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(8, "Use at least 8 characters.").max(72).refine(
    (value) => new TextEncoder().encode(value).length <= 72,
    "Use a password of at most 72 UTF-8 bytes.",
  ),
});

export const profileSchema = z.object({
  display_name: z.string().trim().min(1).max(100),
  education_level: z.string().trim().min(1).max(100),
  academic_discipline: z.string().trim().min(1).max(120),
  career_interests: z.string().trim().min(1).max(500),
});
