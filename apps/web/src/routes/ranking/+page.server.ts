/** /ranking — public leaderboards of PUBLIC careers (ADR-035). No login needed. */
import type { PageServerLoad } from './$types';
import { ranking, rankingByFanBase, rankingByOnlineFans } from '$lib/server/community';
import { currentSeason, seasonTick, seasonPodiums, daysLeft } from '$lib/server/elo-season';

const TABS = ['elo', 'masa', 'online'] as const;
type Tab = (typeof TABS)[number];

export const load: PageServerLoad = async ({ url }) => {
  void seasonTick().catch(() => {});
  const [season, podiums] = await Promise.all([currentSeason(), seasonPodiums()]);
  const q = url.searchParams.get('tab');
  const tab: Tab = (TABS as readonly string[]).includes(q ?? '') ? (q as Tab) : 'elo';
  const rows =
    tab === 'elo'
      ? (await ranking(50)).map((c) => ({ ...c, value: c.elo }))
      : tab === 'masa'
        ? (await rankingByFanBase(50)).map((c) => ({ ...c, value: c.fanBase }))
        : (await rankingByOnlineFans(50)).map((c) => ({ ...c, value: c.onlineFans }));
  return {
    season: { number: season.number, daysLeft: daysLeft(season) },
    podiums: podiums.map((p) => ({ number: p.number, rank: p.rank, elo: p.elo, prizeK: p.prizeK, clubName: p.clubName, username: p.username, code: p.code })),
    tab,
    rows: rows.map((c) => ({ code: c.code, clubName: c.clubName, username: c.username, division: c.division, city: c.city, kitPrimary: c.kitPrimary, kitSecondary: c.kitSecondary, value: c.value })),
  };
};
