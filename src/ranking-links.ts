import type { GameMode } from './types';

function publicSite(origin: string | undefined): string {
  return origin === 'https://chameleonjp.com' ? origin : 'https://chameleonjp-lab.github.io';
}

export function flightGameUrl(origin = globalThis.location?.origin): string {
  return `${publicSite(origin)}/faitofuraito/`;
}

/** Keep the selected flight mode and the current public site on the lab detail page. */
export function flightRankingUrl(mode: GameMode, origin = globalThis.location?.origin): string {
  const site = publicSite(origin);
  return `${site}/chameleonjp_lab/ranking.html?game=faitofuraito&difficulty=${mode}`;
}
