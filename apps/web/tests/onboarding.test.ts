import { describe, it, expect } from 'vitest';
import { buildSteps } from '../src/lib/server/onboarding';

const none = { lineupSet: false, advanced: false, matchPlayed: false, isPublic: false, visitedClub: false, challenged: false, stadiumStarted: false };

describe('onboarding steps', () => {
  it('test_onboarding_new_career_all_pending_lineup_first', () => {
    const steps = buildSteps(none);
    expect(steps.every((s) => !s.done)).toBe(true);
    expect(steps[0]!.key).toBe('lineup');
  });

  it('test_onboarding_facts_tick_their_steps', () => {
    const steps = buildSteps({ ...none, lineupSet: true, isPublic: true });
    const done = steps.filter((s) => s.done).map((s) => s.key);
    expect(done).toEqual(['lineup', 'public']);
    expect(steps.find((s) => !s.done)!.key).toBe('advance');
  });
});
