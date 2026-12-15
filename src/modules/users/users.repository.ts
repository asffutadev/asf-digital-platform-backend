import { db } from "../../db/index.js";
import { users } from "../../db/schema/index.js";
import { eq } from "drizzle-orm";
import { AppError } from "../../errors/appError.js";
import type { UpdateProfileInput } from "./users.validation.js";
import { splitMemberName } from "../../utils/memberName.js";

type UserRow = typeof users.$inferSelect;

// Never send the password hash to any client.
function withoutPasswordHash(user: UserRow | null | undefined) {
  if (!user) return user;
  const { passwordHash: _passwordHash, ...safe } = user;
  return safe;
}

export async function getProfile(userId: string) {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  return withoutPasswordHash(user);
}

export async function updateProfile(userId: string, input: UpdateProfileInput) {
  const { name, firstName, lastName, ...profileFields } = input;
  let updatedName = name;

  if (firstName !== undefined || lastName !== undefined) {
    const current = await db.query.users.findFirst({
      columns: { name: true },
      where: eq(users.id, userId),
    });

    if (!current) {
      throw AppError.notFound("User not found", "USER_NOT_FOUND");
    }

    const currentParts = splitMemberName(current.name);
    updatedName = [
      firstName === undefined ? currentParts.firstName : firstName,
      lastName === undefined ? currentParts.lastName : lastName,
    ]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
      .map((part) => part.trim())
      .join(" ");
  }

  if (updatedName !== undefined && updatedName.trim().length < 2) {
    throw AppError.badRequest("Name is too short", "VALIDATION_ERROR");
  }

  const [updated] = await db
    .update(users)
    .set({
      ...profileFields,
      ...(updatedName !== undefined ? { name: updatedName } : {}),
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();

  if (!updated) {
    throw AppError.notFound("User not found", "USER_NOT_FOUND");
  }

  return withoutPasswordHash(updated);
}