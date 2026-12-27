/** Web Push fan-out (ADR-039): every device gets the message; gone endpoints are pruned. */
import { describe, it, expect } from 'vitest';
import { sendPush, type PushDeps, type PushSub } from '../src/lib/server/push';

const sub = (n: string): PushSub => ({ endpoint: `https://push.example/${n}`, p256dh: 'k', auth: 'a' });

describe('push', () => {
  it('test_push_sendPush_sends_to_all_devices_and_prunes_gone_ones', async () => {
    // Arrange: 3 devices; one 410 Gone, one transient 500.
    const removed: string[] = [];
    const payloads: string[] = [];
    const deps: PushDeps = {
      list: async () => [sub('ok'), sub('gone'), sub('flaky')],
      remove: async (e) => { removed.push(e); },
      send: async (s, p) => {
        payloads.push(p);
        if (s.endpoint.endsWith('gone')) throw Object.assign(new Error('gone'), { statusCode: 410 });
        if (s.endpoint.endsWith('flaky')) throw Object.assign(new Error('boom'), { statusCode: 500 });
      },
    };

    // Act
    const ok = await sendPush('u1', { title: 'T', body: 'B', url: '/x' }, deps);

    // Assert
    expect(ok).toBe(1);
    expect(payloads).toHaveLength(3);
    expect(JSON.parse(payloads[0]!)).toEqual({ title: 'T', body: 'B', url: '/x' });
    expect(removed).toEqual(['https://push.example/gone']);
  });
});
