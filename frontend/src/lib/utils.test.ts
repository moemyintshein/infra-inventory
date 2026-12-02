import { describe, expect, it } from "vitest";
import { formatBytes, formatDate, formatMemory, fromGigabytes, gbToMb, initials, mbToGb, percent, toGigabytes } from "./utils";

describe("formatting helpers", () => {
  it("formats byte capacities into human readable units", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1024 ** 3)).toBe("1.0 GB");
    expect(formatBytes("1099511627776")).toBe("1.0 TB");
    expect(formatBytes(null)).toBe("—");
    expect(formatBytes("not-a-number")).toBe("—");
  });

  it("converts between GB and bytes", () => {
    expect(fromGigabytes(2)).toBe(2 * 1024 ** 3);
    expect(toGigabytes(2 * 1024 ** 3)).toBe("2");
    expect(fromGigabytes("")).toBeUndefined();
  });

  it("converts and formats memory between MB and GB", () => {
    expect(mbToGb(131072)).toBe(128);
    expect(mbToGb(1536)).toBe(1.5);
    expect(mbToGb(null)).toBeNull();
    expect(gbToMb(128)).toBe(131072);
    expect(gbToMb(1.5)).toBe(1536);
    expect(gbToMb("")).toBeNull();
    expect(formatMemory(131072)).toBe("128 GB");
    expect(formatMemory(1536)).toBe("1.5 GB");
    expect(formatMemory(null)).toBe("—");
  });

  it("returns initials and safe defaults", () => {
    expect(initials("Ada", "Lovelace")).toBe("AL");
    expect(initials(undefined, undefined, "X")).toBe("X");
  });

  it("formats percentages and dates defensively", () => {
    expect(percent(63.456)).toBe("63.5%");
    expect(percent(null)).toBe("—");
    expect(formatDate(null)).toBe("—");
  });
});
