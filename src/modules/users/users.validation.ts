import { z } from "zod";

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(255).optional(),
  firstName: z.string().trim().min(1).max(100).nullable().optional(),
  lastName: z.string().trim().min(1).max(100).nullable().optional(),
  phoneNumber: z.string().trim().max(50).optional(),
  avatarUrl: z.string().url().optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;