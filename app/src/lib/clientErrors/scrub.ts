// Mirrors supabase/functions/client-errors/payload.ts. The server redacts again, so this is defense in depth.
const REDACTIONS: Array<[RegExp, string]> = [
  [/eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g, '[jwt]'],
  [/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [token]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [/[A-Za-z0-9._-]{2,}@[A-Za-z]{2,}(?![A-Za-z0-9.])/g, '[upi]'],
  [/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/g, '[phone]'],
  [/\+\d[\d\s-]{7,}\d/g, '[phone]'],
  [/(?<![\w.])(?:\d[ -]?){11,18}\d(?![\w.])/g, '[number]'],
];

export function scrubText(text: string, maxLength: number): string {
  let out = text;
  for (const [pattern, replacement] of REDACTIONS) out = out.replace(pattern, replacement);
  return out.slice(0, maxLength);
}

// Query strings and fragments can carry tokens or contact details, so they are dropped.
export function scrubRoute(route: string | null | undefined): string | null {
  if (!route) return null;
  const cleaned = scrubText(route.split(/[?#]/)[0] ?? '', 200);
  return cleaned.length > 0 ? cleaned : null;
}
