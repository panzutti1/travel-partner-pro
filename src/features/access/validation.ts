import { z } from "zod";
import { isAccessRole } from "./model";

export const newAccountSchema = z.object({
  email: z.string().trim().email(),
  fullName: z.string().trim().min(1).max(120),
  password: z.string().min(12).max(128),
});
export const resetAccountSchema = z.object({
  userId: z.string().uuid(),
  password: z.string().min(12).max(128),
});
export const rolesSchema = z.object({
  userId: z.string().uuid(),
  roles: z.array(z.string().refine(isAccessRole)).max(7),
});
export const activationSchema = z.object({ userId: z.string().uuid(), active: z.boolean() });
