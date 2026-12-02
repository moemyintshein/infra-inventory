import { describe, expect, it } from "vitest";
import { deriveStorageHealth } from "../../src/lib/storage-health";

describe("storage health", () => {
  it("derives health from utilisation", () => {
    expect(deriveStorageHealth(2.59, 1000)).toBe("healthy");
    expect(deriveStorageHealth(79.99, 1000)).toBe("healthy");
    expect(deriveStorageHealth(80, 1000)).toBe("warning");
    expect(deriveStorageHealth(89.99, 1000)).toBe("warning");
    expect(deriveStorageHealth(90, 1000)).toBe("critical");
    expect(deriveStorageHealth(100, 1000)).toBe("critical");
  });

  it("keeps a reported provider health status", () => {
    expect(deriveStorageHealth(10, 1000, "critical")).toBe("critical");
    expect(deriveStorageHealth(95, 1000, "healthy")).toBe("healthy");
  });

  it("returns unknown when capacity is unavailable", () => {
    expect(deriveStorageHealth(95, 0)).toBe("unknown");
    expect(deriveStorageHealth(null, null)).toBe("unknown");
  });
});
