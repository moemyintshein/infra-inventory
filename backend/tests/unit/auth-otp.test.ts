import { describe, expect, it } from "vitest";
import { escapeLdapFilter } from "../../src/lib/ldap-filter";
import { normalizeRecoveryCode, otpRequiredForUser } from "../../src/lib/otp-policy";

describe("directory filter escaping", () => {
  it("escapes LDAP filter metacharacters", () => {
    expect(escapeLdapFilter("jdoe")).toBe("jdoe");
    expect(escapeLdapFilter("a*b(c)d\\e")).toBe("a\\2ab\\28c\\29d\\5ce");
    expect(escapeLdapFilter("x\0y")).toBe("x\\00y");
  });
});

describe("OTP policy", () => {
  const viewer = { otpEnabled: false, roles: [{ role: { slug: "viewer" } }] };
  const admin = { otpEnabled: false, roles: [{ role: { slug: "administrator" } }] };

  it("keeps OTP optional unless the user has enrolled", () => {
    expect(otpRequiredForUser(viewer, "optional")).toEqual({ required: false, enrollmentRequired: false });
    expect(otpRequiredForUser({ ...viewer, otpEnabled: true }, "off")).toEqual({ required: true, enrollmentRequired: false });
  });

  it("requires enrolment for administrators when policy is admins", () => {
    expect(otpRequiredForUser(admin, "admins")).toEqual({ required: true, enrollmentRequired: true });
    expect(otpRequiredForUser(viewer, "admins")).toEqual({ required: false, enrollmentRequired: false });
  });

  it("requires enrolment for everyone when policy is all", () => {
    expect(otpRequiredForUser(viewer, "all")).toEqual({ required: true, enrollmentRequired: true });
  });
});

describe("recovery codes", () => {
  it("normalises display and input formats", () => {
    expect(normalizeRecoveryCode("AB12C-DE34F")).toBe("AB12CDE34F");
    expect(normalizeRecoveryCode("ab12cde34f")).toBe("AB12CDE34F");
  });
});
