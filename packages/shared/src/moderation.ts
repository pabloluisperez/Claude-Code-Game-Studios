/**
 * Public-name moderation (usernames, club and manager names are visible to
 * everyone in Comunidad/Ranking). Deliberately small: normalises accents and
 * leetspeak, then matches a blocklist of insults/slurs as whole tokens or as
 * parts of a token, with an allowlist for ordinary words that contain them
 * ("disputa", "computadora", "Scunthorpe"…).
 * ponytail: static list; swap for a maintained service if abuse shows up.
 */

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

/** Roots blocked anywhere inside a token (high confidence). */
const ROOTS = [
  'puta', 'puto', 'mierda', 'gilipollas', 'cabron', 'polla', 'joder', 'follar', 'maricon', 'marica', 'zorra', 'subnormal',
  'retrasad', 'mongolo', 'hitler', 'nazi', 'verga', 'chocho', 'ojete', 'pajero', 'bollera', 'sudaca', 'panchito', 'coño',
  'fuck', 'shit', 'cunt', 'bitch', 'nigger', 'nigga', 'faggot', 'whore', 'slut', 'pussy', 'rapist',
];
/** Blocked only as a whole token (too short / too common inside words). */
const WORDS = new Set(['hdp', 'culo', 'pene', 'picha', 'cock', 'dick', 'rape', 'fag', 'kkk']);
/** Ordinary words that contain a root. */
const ALLOW = ['disputa', 'diputa', 'imputa', 'reputa', 'computa', 'scunthorpe'];

function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/ñ/g, '\u0001') // keep ñ (coño ≠ cono) through accent stripping
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    // eslint-disable-next-line no-control-regex -- \u0001 is our own ñ placeholder from two lines up
    .replace(/\u0001/g, 'ñ')
    .replace(/[01345!7@$]/g, (c) => LEET[c] ?? c)
    .replace(/(.)\1{2,}/g, '$1$1'); // fuuuuck → fuuck
}

/** True if a public name contains an insult or slur. */
export function isOffensiveName(raw: string): boolean {
  const text = normalise(raw);
  const tokens = text.split(/[^a-zñ]+/).filter(Boolean);
  const collapse = (t: string) => t.replace(/(.)\1+/g, '$1');
  for (const tok of tokens) {
    const t = collapse(tok);
    if (WORDS.has(t) || WORDS.has(tok)) return true;
    if (ALLOW.some((a) => tok.includes(a.trim()))) continue;
    if (ROOTS.some((r) => t.includes(collapse(r)) || tok.includes(r))) return true;
  }
  // Separator tricks: "p.u.t.a", "f_u_c_k".
  const joined = collapse(tokens.join(''));
  if (tokens.length > 2 && tokens.every((x) => x.length <= 2) && ROOTS.some((r) => joined.includes(collapse(r)))) return true;
  return false;
}
