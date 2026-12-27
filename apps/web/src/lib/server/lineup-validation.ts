/**
 * Server-side validation of a submitted starting XI (/lineup ?/save).
 * Returns a Spanish error message, or null when the XI is valid.
 */
export function validateStartingXI(ids: readonly string[], roster: ReadonlyMap<string, string>): string | null {
  if (ids.length !== 11) return `Debes seleccionar exactamente 11 jugadores (seleccionaste ${ids.length}).`;
  if (new Set(ids).size !== ids.length) return 'No puedes repetir jugadores en el XI.';
  if (ids.some((id) => !roster.has(id))) return 'Hay jugadores que no pertenecen a tu plantilla.';
  if (!ids.some((id) => roster.get(id) === 'GK')) return 'Debes incluir al menos 1 portero (GK) en el XI.';
  return null;
}
