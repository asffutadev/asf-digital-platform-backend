import { z } from "zod";
import { canonicalSubgroups } from "../../config/subgroups.config.js";

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  name: z.string().trim().min(2, "Name is too short").max(255),
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  departmentId: z
    .string({ message: "Department is required" })
    .trim()
    .min(1, "Department is required"),
  academicLevel: z.enum(["100 Level", "200 Level", "300 Level", "400 Level", "500 Level", "Postgraduate", "Alumni"]),
  gender: z.enum(["Male", "Female"], { message: "Gender is required" }),
  programDurationYears: z.union([z.literal(4), z.literal(5)]).default(4),
  phoneNumber: z.string().trim().max(50).optional(),
  subgroup: z.enum(canonicalSubgroups).optional(),
}).superRefine((input, ctx) => {
  if ((input.firstName === undefined) !== (input.lastName === undefined)) {
    ctx.addIssue({
      code: "custom",
      message: "firstName and lastName must be provided together",
      path: [input.firstName === undefined ? "firstName" : "lastName"],
    });
  }
});

export type RegisterInput = z.infer<typeof registerSchema>;
export const verifyTokenSchema = z.object({
  token: z.string().min(1, "Token is required"),
});

export type VerifyTokenInput = z.infer<typeof verifyTokenSchema>;

export const magicLinkRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email("Invalid email address"),
});

export type MagicLinkRequestInput = z.infer<typeof magicLinkRequestSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(128),
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;