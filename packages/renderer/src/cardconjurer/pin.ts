// CardConjurer pinned commit — see docs/v2-architecture.md §4 ("CardConjurer update workflow").
//
// Keep this SHA and repository in sync with server/card-conjurer.sh. After changing them, run
//   pnpm setup:cardconjurer        # fetches CC at the new SHA into external/cardconjurer/
//   pnpm generate-goldens          # regenerate every renderer's goldens
//   cd collection && git diff -- goldens/    # visually review pixel changes
// Commit code + PNG changes together in a linked PR (blesses intended changes; fails on regressions).
//
// The pin's SHA was set at the start of Phase 1d (see docs/v2-phase1d-static-export.md).
// Bumping is a deliberate action, gated by the golden-image suite.
//
// This file's contents feed the CC bridge's cache-invalidation token (see ./version.ts and
// ../cache.ts's `withCache`): bumping CARDCONJURER_PIN changes that hash, which changes every
// downstream cache key, so a CC upgrade automatically invalidates every previously-cached
// render — no manual cache-clearing step needed alongside the `pnpm setup:cardconjurer` /
// `pnpm generate-goldens` workflow above.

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
