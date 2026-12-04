import { describe, expect, it } from "vitest";
import {
  applicationUpdateSchema,
  assetCreateSchema,
  assetServiceUpdateSchema,
  assetUpdateSchema,
  datastoreUpdateSchema,
  documentUpdateSchema,
  hypervisorUpdateSchema,
  integrationUpdateSchema,
  ipAddressUpdateSchema,
  networkDeviceUpdateSchema,
  networkInterfaceUpdateSchema,
  operatingSystemUpdateSchema,
  portUpdateSchema,
  storagePoolUpdateSchema,
  storageSystemUpdateSchema,
  storageVolumeUpdateSchema,
  virtualMachineCreateSchema,
  virtualMachineUpdateSchema,
  virtualizationManagerUpdateSchema,
} from "@infravault/shared";

/**
 * Schemas derived with `.partial()` keep create-time `.default()` values in
 * Zod. If those are not overridden, an empty PATCH silently resets fields to
 * their defaults. Every update schema must therefore parse `{}` to `{}`.
 */
const updateSchemas = {
  assetUpdateSchema,
  applicationUpdateSchema,
  assetServiceUpdateSchema,
  datastoreUpdateSchema,
  documentUpdateSchema,
  hypervisorUpdateSchema,
  integrationUpdateSchema,
  ipAddressUpdateSchema,
  networkDeviceUpdateSchema,
  networkInterfaceUpdateSchema,
  operatingSystemUpdateSchema,
  portUpdateSchema,
  storagePoolUpdateSchema,
  storageSystemUpdateSchema,
  storageVolumeUpdateSchema,
  virtualMachineUpdateSchema,
  virtualizationManagerUpdateSchema,
};

describe("update schemas do not inject create defaults", () => {
  for (const [name, schema] of Object.entries(updateSchemas)) {
    it(`${name} accepts an empty patch without changing fields`, () => {
      const parsed = schema.safeParse({});
      expect(parsed.success).toBe(true);
      if (parsed.success) expect(parsed.data).toEqual({});
    });
  }
});

describe("integration updates", () => {
  it("allows clearing the credential with an empty value or null", () => {
    expect(integrationUpdateSchema.parse({ credentialId: "" }).credentialId).toBeNull();
    expect(integrationUpdateSchema.parse({ credentialId: null }).credentialId).toBeNull();
    expect(integrationUpdateSchema.parse({ credentialId: "00000000-0000-4000-8000-000000000001" }).credentialId).toBe(
      "00000000-0000-4000-8000-000000000001",
    );
    expect(integrationUpdateSchema.parse({}).credentialId).toBeUndefined();
  });

  it("allows clearing an endpoint with an empty value or null", () => {
    expect(integrationUpdateSchema.parse({ endpoint: "" }).endpoint).toBeNull();
    expect(integrationUpdateSchema.parse({ endpoint: null }).endpoint).toBeNull();
    expect(integrationUpdateSchema.parse({ endpoint: "https://vcenter.example.test" }).endpoint).toBe(
      "https://vcenter.example.test",
    );
    expect(integrationUpdateSchema.parse({}).endpoint).toBeUndefined();
  });
});

describe("asset code and category", () => {
  it("accepts code and category on asset create and clears them on empty update", () => {
    const created = assetCreateSchema.parse({
      hostname: "vm-lcs-01.example.com",
      assetTypeId: "00000000-0000-4000-8000-000000000001",
      assetCode: "LCS",
      assetCategory: "Line of Business",
    });
    expect(created.assetCode).toBe("LCS");
    expect(created.assetCategory).toBe("Line of Business");

    const cleared = assetUpdateSchema.parse({ assetCode: "", assetCategory: "" });
    expect(cleared.assetCode).toBeNull();
    expect(cleared.assetCategory).toBeNull();
  });

  it("accepts code and category on VM create", () => {
    const parsed = virtualMachineCreateSchema.parse({
      hostname: "vm-lcs-02.example.com",
      assetCode: "LCS",
      assetCategory: "Business",
    });
    expect(parsed.assetCode).toBe("LCS");
    expect(parsed.assetCategory).toBe("Business");
  });
});
