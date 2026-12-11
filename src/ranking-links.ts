import type { GameMode } from './types';

/** Keep the selected flight mode and the current public site on the lab detail page. */
export function flightRankingUrl(mode: GameMode, origin = globalThis.location?.origin): string {
  const site = origin === 'https://chameleonjp.com' ? origin : 'https://chameleonjp-lab.github.io';
  return `${site}/chameleonjp_lab/ranking.html?game=faitofuraito&difficulty=${mode}`;
}
