import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flightRankingUrl } from '../src/ranking-links';

test('detail ranking links preserve the current mode in the lab two-mode selector', () => {
  for (const mode of ['easy', 'normal'] as const) {
    assert.equal(
      flightRankingUrl(mode),
      `https://chameleonjp-lab.github.io/chameleonjp_lab/ranking.html?game=faitofuraito&difficulty=${mode}`,
    );
  }
});

test('both public sites keep the difficulty and unrecognized sites cannot change the destination', () => {
  const current = 'https://chameleonjp-lab.github.io';
  const next = 'https://chameleonjp.com';
  for (const mode of ['easy', 'normal'] as const) {
    const path = `/chameleonjp_lab/ranking.html?game=faitofuraito&difficulty=${mode}`;
    assert.equal(flightRankingUrl(mode, next), next + path);
    assert.equal(flightRankingUrl(mode, current), current + path);
    for (const site of ['http://chameleonjp.com', next + '.invalid', next + ':8443']) {
      assert.equal(flightRankingUrl(mode, site), current + path);
    }
  }
});
