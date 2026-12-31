// CardConjurer pinned commit — see docs/v2-architecture.md §4 ("CardConjurer update workflow").
//
// Keep this SHA and repository in sync with server/card-conjurer.sh. After changing them, run
//   npm run build:packages && npm run setup:cardconjurer
//   npm run setup:chromium && npm run test:golden
// Review the report before regenerating affected PNGs. Commit the collection files separately.
//
// The pin's SHA was set at the start of Phase 1d (see docs/v2-phase1d-static-export.md).
// Bumping is a deliberate action, gated by the golden-image suite.
//
// This file's contents feed the CC bridge's cache-invalidation token (see ./version.ts and
// ../cache.ts's `withCache`): bumping CARDCONJURER_PIN changes that hash, which changes every
// downstream cache key, so a CC upgrade automatically invalidates every previously-cached
// render — no manual cache-clearing step needed alongside the `npm run setup:cardconjurer` /
// `npm run generate-goldens` workflow above.

export type CardconjurerPin = {
  sha: string;
  display: string;
  repo: string;
};

export const CARDCONJURER_PIN: CardconjurerPin = {
  sha: 'd600c21438abcbf37d9166bf2960f1cb8add2682',
  display: 'd600c214 (text-avoidance-areas)',
  repo: 'https://github.com/simonkarman/cardconjurer.git',
};
