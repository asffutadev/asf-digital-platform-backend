import { describe, expect, it } from "vitest";
import { registerSchema } from "../src/modules/auth/auth.validation.js";
import { updateProfileSchema } from "../src/modules/users/users.validation.js";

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

  it("requires structured first and last names together when either is supplied", () => {
    const result = registerSchema.safeParse({ ...validRegistration, firstName: "Temiloluwa" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.flatten().fieldErrors.lastName).toContain("firstName and lastName must be provided together");
    }
  });

  it("does not infer structured names from the legacy full-name field", () => {
    const result = registerSchema.safeParse({ ...validRegistration, name: "AFOLABI Temiloluwa" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.firstName).toBeUndefined();
      expect(result.data.lastName).toBeUndefined();
    }
  });

  it("accepts null structured names for clearing a profile value", () => {
    expect(updateProfileSchema.safeParse({ firstName: null }).success).toBe(true);
  });

  it("exposes only the canonical identity fields", () => {
    const registration = registerSchema.safeParse({
      ...validRegistration,
      firstName: "Temiloluwa",
      lastName: "Afolabi",
    });
    expect(registration.success).toBe(true);
    if (registration.success) {
      expect(Object.keys(registration.data)).toEqual([
        "email", "password", "name", "firstName", "lastName", "departmentId", "academicLevel",
        "gender", "programDurationYears",
      ]);
    }

    const profile = updateProfileSchema.safeParse({ firstName: "Temiloluwa", lastName: "Afolabi" });
    expect(profile.success).toBe(true);
    if (profile.success) {
      expect(Object.keys(profile.data)).toEqual(["firstName", "lastName"]);
    }
  });

  it("rejects empty structured names instead of persisting an empty value", () => {
    expect(updateProfileSchema.safeParse({ firstName: "  " }).success).toBe(false);
  });
});
