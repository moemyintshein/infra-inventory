import net from "node:net";
import { BadRequestError } from "./errors";

export type IpFamily = "ipv4" | "ipv6";

export interface ParsedSubnet {
  cidr: string;
  family: IpFamily;
  prefixLength: number;
  networkAddress: string;
  broadcast: string | null;
  contains(address: string): boolean;
}

function ipv4ToInt(address: string): number {
  return address.split(".").reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

function intToIpv4(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join(".");
}

function ipv6ToBigInt(address: string): bigint {
  if (!address.includes(":")) throw new BadRequestError("Invalid IPv6 address");
  const [headRaw, tailRaw] = address.split("::");
  const head = headRaw ? headRaw.split(":").filter(Boolean) : [];
  const tail = tailRaw !== undefined && tailRaw !== "" ? tailRaw.split(":").filter(Boolean) : [];
  const missing = 8 - head.length - tail.length;
  if (!address.includes("::") && head.length + tail.length !== 8) {
    throw new BadRequestError("Invalid IPv6 address");
  }
  if (missing < 0) throw new BadRequestError("Invalid IPv6 address");
  const groups = [...head, ...Array(address.includes("::") ? missing : 0).fill("0"), ...tail];
  return groups.reduce((acc, group) => (acc << 16n) | BigInt(parseInt(group, 16)), 0n);
}

function bigIntToIpv6(value: bigint): string {
  const groups: string[] = [];
  for (let shift = 112n; shift >= 0n; shift -= 16n) {
    groups.push(((value >> shift) & 0xffffn).toString(16));
  }
  // Compress the longest run of zero groups.
  const best = { start: -1, length: 0 };
  let current = { start: -1, length: 0 };
  groups.forEach((group, index) => {
    if (group === "0") {
      if (current.start === -1) current.start = index;
      current.length += 1;
      if (current.length > best.length) {
        best.start = current.start;
        best.length = current.length;
      }
    } else {
      current = { start: -1, length: 0 };
    }
  });
  if (best.length > 1) {
    const before = groups.slice(0, best.start).join(":");
    const after = groups.slice(best.start + best.length).join(":");
    return `${before}::${after}`;
  }
  return groups.join(":");
}

export function detectFamily(address: string): IpFamily {
  if (net.isIPv4(address)) return "ipv4";
  if (net.isIPv6(address)) return "ipv6";
  throw new BadRequestError(`"${address}" is not a valid IP address`);
}

export function assertIp(address: string): IpFamily {
  return detectFamily(address);
}

export function parseSubnet(cidr: string): ParsedSubnet {
  const [address, prefixRaw] = cidr.split("/");
  if (!address || prefixRaw === undefined) throw new BadRequestError("Enter a subnet in CIDR notation, e.g. 10.0.0.0/24");

  const family = detectFamily(address);
  const maxPrefix = family === "ipv4" ? 32 : 128;
  const prefixLength = Number(prefixRaw);
  if (!Number.isInteger(prefixLength) || prefixLength < 0 || prefixLength > maxPrefix) {
    throw new BadRequestError(`Prefix length must be between 0 and ${maxPrefix}`);
  }

  if (family === "ipv4") {
    const mask = prefixLength === 0 ? 0 : (0xffffffff << (32 - prefixLength)) >>> 0;
    const network = (ipv4ToInt(address) & mask) >>> 0;
    const broadcast = (network | (~mask >>> 0)) >>> 0;
    return {
      cidr,
      family,
      prefixLength,
      networkAddress: intToIpv4(network),
      broadcast: intToIpv4(broadcast),
      contains(candidate: string) {
        if (!net.isIPv4(candidate)) return false;
        return (ipv4ToInt(candidate) & mask) >>> 0 === network;
      },
    };
  }

  const value = ipv6ToBigInt(address);
  const hostBits = 128n - BigInt(prefixLength);
  const mask = hostBits === 0n ? (1n << 128n) - 1n : (((1n << 128n) - 1n) << hostBits) & ((1n << 128n) - 1n);
  const network = value & mask;
  return {
    cidr,
    family,
    prefixLength,
    networkAddress: bigIntToIpv6(network),
    broadcast: null,
    contains(candidate: string) {
      if (!net.isIPv6(candidate)) return false;
      return (ipv6ToBigInt(candidate) & mask) === network;
    },
  };
}
