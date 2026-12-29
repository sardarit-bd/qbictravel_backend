const INTERNAL_NET_PRICE_KEYS = new Set([
  "netPrice",
  "netPriceSnapshot",
  "netPriceAdult",
  "netPriceChild",
  "adultNetPrice",
  "childNetPrice",
  "netSellingPrice",
]);

/**
 * Case-insensitive check for strict ADMIN role.
 * Staff, Agent, Customer, and Guest roles all return false.
 */
export function isAdminRole(role?: string | null): boolean {
  return typeof role === "string" && role.trim().toUpperCase() === "ADMIN";
}

function stripDeep(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }

  if (value instanceof Date) {
    return value;
  }

  if (seen.has(value)) {
    return value;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => stripDeep(item, seen));
  }

  // Preserve Prisma Decimal or custom class instances with toNumber/toJSON
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) {
    return value;
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (INTERNAL_NET_PRICE_KEYS.has(key)) {
      continue;
    }
    out[key] = stripDeep(val, seen);
  }
  return out;
}

/**
 * Recursively removes internal Net Price fields from any API response payload
 * when the caller is not an authenticated ADMIN.
 */
export function stripInternalNetPrice<T>(payload: T, isAdmin: boolean): T {
  if (isAdmin) {
    return payload;
  }
  return stripDeep(payload, new WeakSet<object>()) as T;
}

/**
 * Strips unauthorized Net Price fields from incoming write payloads
 * when the caller is not an authenticated ADMIN.
 */
export function stripUnauthorizedNetPriceInput<T>(input: T, isAdmin: boolean): T {
  if (isAdmin) {
    return input;
  }
  return stripDeep(input, new WeakSet<object>()) as T;
}
