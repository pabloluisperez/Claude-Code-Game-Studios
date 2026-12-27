const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a canonical UUID — check route params before they reach a uuid column (else Postgres 500s). */
export function isUuid(s: string): boolean {
  return UUID_RE.test(s);
}
