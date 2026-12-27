const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(String(value || "").trim());
}

/**
 * Converts any tour name (including accented / non-ASCII / special characters)
 * into a clean, lowercase, hyphen-separated, URL-safe SEO slug.
 */
export function slugifyTourName(rawName: string): string {
  const normalized = String(rawName || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100)
    .replace(/-+$/g, "");

  return normalized || "tour";
}

/**
 * Generates a unique slug by checking `slugExists(candidate)` and appending
 * `-2`, `-3`, ... on collision.
 */
export async function generateUniqueServiceSlug(
  rawName: string,
  slugExists: (candidate: string) => Promise<boolean>
): Promise<string> {
  const base = slugifyTourName(rawName);
  if (!(await slugExists(base))) {
    return base;
  }

  let suffix = 2;
  while (suffix <= 500) {
    const candidate = `${base}-${suffix}`;
    if (!(await slugExists(candidate))) {
      return candidate;
    }
    suffix++;
  }

  return `${base}-${Date.now()}`;
}
