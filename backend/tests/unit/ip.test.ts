import { describe, expect, it } from "vitest";
import { parseSubnet } from "../../src/lib/ip";
import { BadRequestError } from "../../src/lib/errors";

describe("subnet parsing", () => {
  it("computes network and broadcast addresses for IPv4", () => {
    const subnet = parseSubnet("10.10.30.0/24");
    expect(subnet.family).toBe("ipv4");
    expect(subnet.prefixLength).toBe(24);
    expect(subnet.networkAddress).toBe("10.10.30.0");
    expect(subnet.broadcast).toBe("10.10.30.255");
  });

  it("normalises a host address to the network address", () => {
    const subnet = parseSubnet("192.168.10.42/25");
    expect(subnet.networkAddress).toBe("192.168.10.0");
    expect(subnet.broadcast).toBe("192.168.10.127");
  });

  it("checks containment using subnet scope", () => {
    const subnet = parseSubnet("10.0.0.0/24");
    expect(subnet.contains("10.0.0.50")).toBe(true);
    expect(subnet.contains("10.0.1.50")).toBe(false);
    expect(subnet.contains("not-an-ip")).toBe(false);
  });

  it("supports IPv6 prefixes", () => {
    const subnet = parseSubnet("2001:db8::/32");
    expect(subnet.family).toBe("ipv6");
    expect(subnet.contains("2001:db8::10")).toBe(true);
    expect(subnet.contains("2001:db9::10")).toBe(false);
  });

  it("rejects malformed input", () => {
    expect(() => parseSubnet("10.0.0.0/33")).toThrow(BadRequestError);
    expect(() => parseSubnet("hello/world")).toThrow(BadRequestError);
  });
});
