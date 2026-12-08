const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type UserIdLookup = (accessToken: string) => Promise<string | null>;

export function bearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

/**
 * Resolves the reporting user only from a verified access token. The request body is never trusted.
 * Missing, anon-key, invalid or unverifiable tokens resolve to null; they are not errors.
 */
export async function resolveVerifiedUserId(
  authorization: string | null,
  anonKey: string | null,
  lookup: UserIdLookup,
): Promise<string | null> {
  const token = bearerToken(authorization);
  if (!token || token === anonKey) return null;
  try {
    const userId = await lookup(token);
    return typeof userId === "string" && UUID.test(userId) ? userId : null;
  } catch {
    return null;
  }
}
