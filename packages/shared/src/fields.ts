import { z } from "zod";

/**
 * Shared field builders used by every module schema.
 *
 * Empty strings from HTML forms are converted to `null` so that clearing a
 * field in the UI actually clears it in the database. `undefined` still means
 * "field not supplied" for PATCH requests.
 */

export const uuidSchema = z.string().uuid();

export const optionalUuid = z.preprocess(
  (v) => (v === "" ? null : v === undefined || v === null ? undefined : v),
  z.string().uuid().optional(),
);

export const nullableUuid = z.preprocess(
  (v) => (v === "" ? null : v === undefined ? undefined : v),
  z.string().uuid().optional().nullable(),
);

export const optionalText = (max = 500) =>
  z.preprocess(
    (v) => (v === "" ? null : v),
    z.string().trim().max(max).optional().nullable(),
  );

export const optionalTextLong = (max = 20000) =>
  z.preprocess(
    (v) => (v === "" ? null : v),
    z.string().trim().max(max).optional().nullable(),
  );

export const optionalEmail = z.preprocess(
  (v) => (v === "" ? null : v),
  z.email("Enter a valid email address").max(255).optional().nullable(),
);

export const optionalInt = (min = 0, max = Number.MAX_SAFE_INTEGER) =>
  z.preprocess(
    (v) => (v === "" || v === null ? null : v === undefined ? undefined : Number(v)),
    z.number().int().min(min).max(max).optional().nullable(),
  );

export const optionalNumber = (min = 0, max = Number.MAX_SAFE_INTEGER) =>
  z.preprocess(
    (v) => (v === "" || v === null ? null : v === undefined ? undefined : Number(v)),
    z.number().min(min).max(max).optional().nullable(),
  );

export const optionalDate = z.preprocess(
  (v) => (v === "" ? null : v),
  z.coerce.date().optional().nullable(),
);

export const optionalBoolean = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : v === "true" ? true : v === "false" ? false : v),
  z.boolean().optional(),
);

export const ipv4OrIpv6 = z.union([z.ipv4("Enter a valid IPv4 address"), z.ipv6("Enter a valid IPv6 address")]);

export const optionalIp = z.preprocess(
  (v) => (v === "" ? null : v),
  ipv4OrIpv6.optional().nullable(),
);

export const macAddress = z
  .string()
  .trim()
  .regex(/^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$|^([0-9A-Fa-f]{4}\.){2}[0-9A-Fa-f]{4}$/, "Enter a valid MAC address");

export const optionalMac = z.preprocess(
  (v) => (v === "" ? null : v),
  macAddress.optional().nullable(),
);
