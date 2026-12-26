import { describe, it, expect } from 'vitest';
import { isOffensiveName } from '../src/moderation.js';
import { signupSchema } from '../src/schemas/auth.js';

describe('isOffensiveName', () => {
  it('test_moderation_blocks_insults_slurs_and_disguises', () => {
    for (const n of ['puta', 'Club Mierda', 'javi_puta', 'hijoputa', 'GILIPOLLAS FC', 'fuuuuck', 'f_u_c_k', 'p.u.t.a', 'sh1t_team', 'n1gger', 'Atlético Cabrón', 'el_hdp', 'Real Polla', 'nazi88', 'C0ñ0']) {
      expect(isOffensiveName(n), n).toBe(true);
    }
  });
  it('test_moderation_allows_ordinary_names', () => {
    for (const n of ['Disputa FC', 'Diputación CF', 'Computadora United', 'Scunthorpe', 'Racing Arenales', 'Real Cantarranas', 'javi_cf', 'Atlético Bellavista', 'Conocidos FC', 'Moro', 'Morón de la Frontera', 'Club Pollensa', 'Sporting Valdeolmos', 'pablo_gol', 'Dickinson']) {
      expect(isOffensiveName(n), n).toBe(false);
    }
  });
  it('test_moderation_signup_schema_rejects_offensive_username', () => {
    const base = { email: 'a@b.test', password: 'x'.repeat(10) };
    expect(signupSchema.safeParse({ ...base, username: 'puta_madre' }).success).toBe(false);
    expect(signupSchema.safeParse({ ...base, username: 'javi_cf' }).success).toBe(true);
  });
});
