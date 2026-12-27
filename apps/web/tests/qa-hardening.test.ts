/**
 * QA hardening pass — pure rules behind the shop, lineup, arcade submit,
 * community challenge and route-param fixes.
 */
import { describe, it, expect } from 'vitest';
import { merchBatchCost, merchBatchCostEurK, merchOrderBlocker } from '@smt/shared';
import { validateStartingXI } from '../src/lib/server/lineup-validation';
import { arcadeSubmittable } from '../src/lib/server/arcade-match';
import { challengeBlockers } from '../src/lib/server/community';
import { isUuid } from '../src/lib/uuid';

describe('shop: merch order cost is charged in k€', () => {
  it('test_small_order_costs_about_one_keur_not_hundreds', () => {
    expect(merchBatchCost('cap', 50)).toBeGreaterThan(100); // € (~208)
    expect(merchBatchCostEurK('cap', 50)).toBe(1); // k€, rounded up — never free
  });
  it('test_keur_cost_is_euro_cost_over_1000_rounded_up', () => {
    const eur = merchBatchCost('shirt', 5000);
    expect(merchBatchCostEurK('shirt', 5000)).toBe(Math.ceil(eur / 1000));
  });
  it('test_blocks_when_balance_below_cost', () => {
    const cost = merchBatchCostEurK('scarf', 1000);
    expect(merchOrderBlocker('scarf', 1000, cost - 1, 0)).toBe('INSUFFICIENT_BALANCE');
    expect(merchOrderBlocker('scarf', 1000, cost, 0)).toBeNull();
  });
  it('test_blocks_second_order_while_one_is_in_production', () => {
    expect(merchOrderBlocker('scarf', 50, 1_000_000, 500)).toBe('IN_PRODUCTION');
  });
});

describe('lineup: validateStartingXI', () => {
  const roster = new Map<string, string>([
    ['gk', 'GK'],
    ...Array.from({ length: 12 }, (_, i) => [`p${i}`, 'MID'] as [string, string]),
  ]);
  const xi = ['gk', ...Array.from({ length: 10 }, (_, i) => `p${i}`)];

  it('test_valid_xi_passes', () => {
    expect(validateStartingXI(xi, roster)).toBeNull();
  });
  it('test_duplicate_ids_rejected', () => {
    expect(validateStartingXI(['gk', ...Array(10).fill('p0')], roster)).toMatch(/repetir/);
  });
  it('test_foreign_id_rejected', () => {
    expect(validateStartingXI([...xi.slice(0, 10), 'someone-else'], roster)).toMatch(/plantilla/);
  });
  it('test_wrong_count_rejected', () => {
    expect(validateStartingXI(xi.slice(0, 10), roster)).toMatch(/exactamente 11/);
  });
  it('test_no_goalkeeper_rejected', () => {
    expect(validateStartingXI(Array.from({ length: 11 }, (_, i) => `p${i}`), roster)).toMatch(/portero/);
  });
});

describe('arcade: only a kicked-off session can take a result', () => {
  it('test_not_started_session_rejected', () => {
    expect(arcadeSubmittable({ state: 'arcade', currentTick: 0 })).toBe(false);
  });
  it('test_started_session_accepted', () => {
    expect(arcadeSubmittable({ state: 'arcade', currentTick: 1 })).toBe(true);
  });
  it('test_completed_session_rejected', () => {
    expect(arcadeSubmittable({ state: 'completed', currentTick: 1 })).toBe(false);
  });
});

describe('community: challengeBlockers', () => {
  it('test_private_and_unplayed_career_lists_both_reasons', () => {
    expect(challengeBlockers({ isPublic: false, currentWeek: 0 })).toHaveLength(2);
  });
  it('test_public_active_career_can_challenge', () => {
    expect(challengeBlockers({ isPublic: true, currentWeek: 3 })).toEqual([]);
  });
});

describe('isUuid', () => {
  it('test_accepts_canonical_uuid_rejects_garbage', () => {
    expect(isUuid('0b8f2c1e-4a5d-4c3b-9e2f-1a2b3c4d5e6f')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid('-'.repeat(36))).toBe(false);
  });
});

describe('user squad salaries', () => {
  it('test_normalize_salaries_keeps_spread_and_total', async () => {
    const { normalizeSalaries } = await import('../src/lib/server/career');
    const raw = [1, 1, 2, 4, 8, 3, 2, 1, 5, 2, 1, 6, 2, 3, 1, 2, 4, 1, 2, 3, 1, 2];
    const out = normalizeSalaries(raw);
    expect(out).toHaveLength(22);
    expect(out.reduce((a, b) => a + b, 0)).toBe(44);
    expect(Math.min(...out)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...out)).toBeGreaterThan(Math.min(...out)); // chollos/paquetes survive
    expect(normalizeSalaries([3, 3])).toEqual([2, 2]);
  });
});
