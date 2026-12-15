import { describe, expect, it } from "vitest";
import { registerSchema } from "../src/modules/auth/auth.validation.js";
import { updateProfileSchema } from "../src/modules/users/users.validation.js";
import { splitMemberName } from "../src/utils/memberName.js";

const validRegistration = {
  email: "member@example.com",
  password: "example-password",
  name: "Afolabi Temiloluwa",
  departmentId: "computer-science",
  gender: "Male",
  academicLevel: "100 Level",
};

describe("member identity validation", () => {
  it("accepts legacy registration without structured identity fields", () => {
    expect(registerSchema.safeParse(validRegistration).success).toBe(true);
  });

  it("accepts a full name and ignores legacy structured registration fields", () => {
    const result = registerSchema.safeParse({
      ...validRegistration,
      name: "AFOLABI Temiloluwa",
      firstName: "Temiloluwa",
      lastName: "Afolabi",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("AFOLABI Temiloluwa");
      expect("firstName" in result.data).toBe(false);
      expect("lastName" in result.data).toBe(false);
    }
  });

  it("accepts a full-name profile update and compatible name-part updates", () => {
    expect(updateProfileSchema.safeParse({ name: "Ada Okafor" }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ firstName: "Ada", lastName: "Okafor" }).success).toBe(true);
  });

  it("rejects attempts to clear both name parts", () => {
    expect(updateProfileSchema.safeParse({ firstName: null, lastName: null }).success).toBe(false);
  });

  it("exposes only the canonical registration fields", () => {
    const registration = registerSchema.safeParse({
      ...validRegistration,
      firstName: "Temiloluwa",
      lastName: "Afolabi",
    });
    expect(registration.success).toBe(true);
    if (registration.success) {
      expect(Object.keys(registration.data)).toEqual([
        "email", "password", "name", "departmentId", "academicLevel",
        "gender", "programDurationYears",
      ]);
    }

    const profile = updateProfileSchema.safeParse({ name: "Temiloluwa Afolabi" });
    expect(profile.success).toBe(true);
    if (profile.success) {
      expect(Object.keys(profile.data)).toEqual(["name"]);
    }
  });

  it("rejects empty full names instead of persisting an empty value", () => {
    expect(updateProfileSchema.safeParse({ name: "  " }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ firstName: "  " }).success).toBe(false);
  });

  it("splits on whitespace and preserves the remaining full surname", () => {
    expect(splitMemberName("  Ada   Grace  Okafor  ")).toEqual({
      firstName: "Ada",
      lastName: "Grace Okafor",
    });
    expect(splitMemberName("Ada")).toEqual({ firstName: "Ada", lastName: null });
    expect(splitMemberName("   ")).toEqual({ firstName: null, lastName: null });
  });
});
