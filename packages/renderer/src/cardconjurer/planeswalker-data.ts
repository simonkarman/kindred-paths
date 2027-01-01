// Frame selection must work before the browser and its fonts are available.
import { loyaltyCostAsString } from '@kindred-paths/shared';
import type { Renderable } from './renderable.js';

export type PlaneswalkerAbility = {
  cost: string;
  content: string;
  height: number;
  startHeight: number;
};

export type PlaneswalkerData = {
  size: 'regular' | 'tall';
  rulesFontSize: number;
  crowded: boolean;
  abilities: PlaneswalkerAbility[];
};

export function computePlaneswalkerData(renderable: Renderable): PlaneswalkerData | undefined {
  if (!renderable.types.includes('planeswalker')) return undefined;

  const abilities: Array<{ cost: string; content: string }> = [
    ...(renderable.hasRules ? [{ cost: '', content: renderable.rules }] : []),
    ...(renderable.loyaltyAbilities ?? []).map(({ cost, content }) => ({
      cost: loyaltyCostAsString(cost),
      content,
    })),
  ];

  const fsRules = renderable.tags?.['fs/rules'];
  const rulesFontSize = -18 + (typeof fsRules === 'number' ? fsRules : 0);

  // Rough line-count heuristic — matches v1 exactly (line 17-23). Not a real text-metrics
  // measurement; produces "regular" vs "tall" bucketing that has proven adequate across the
  // v1 corpus.
  const heights = abilities.map(({ content }) => {
    const padding = 115 + rulesFontSize;
    const containsNewLine = content.includes('{lns}');
    const numberOfLines = Math.ceil(
      content.length / Math.max(10, 33 - rulesFontSize / 3) + (containsNewLine ? 0.5 : 0),
    );
    const lineHeight = 75 + rulesFontSize / 2;
    return padding + numberOfLines * lineHeight;
  });
  const totalHeight = heights.reduce((a, b) => a + b, 0);
  const size: PlaneswalkerData['size'] = totalHeight > 820 ? 'tall' : 'regular';

  // Expand abilities to fill the target height with a margin of 30.
  const targetHeight = (size === 'tall' ? 1010 : 820) - 30;
  if (targetHeight > totalHeight && abilities.length > 0) {
    const additional = Math.max(0, Math.floor((targetHeight - totalHeight) / abilities.length));
    for (let i = 0; i < heights.length; i++) heights[i] += additional;
  }

  return {
    size,
    crowded: size === 'tall' && totalHeight > targetHeight,
    rulesFontSize,
    abilities: abilities.map((ability, index) => ({
      ...ability,
      height: heights[index],
      startHeight: heights.slice(0, index).reduce((a, b) => a + b, 0),
    })),
  };
}

// Tall frames have 1010px below the type bar. Reserve 30px at the bottom and
// leave breathing room around every line group, including one-line abilities.
export function fitCrowdedAbilities(
  layout: PlaneswalkerData,
  measure: (index: number, fontSize: number) => number,
): void {
  const available = 980;
  const count = layout.abilities.length;
  if (!layout.crowded || !count) return;
  let font = Math.min(layout.rulesFontSize, -28);
  let heights: number[], total: number;
  for (;;) {
    heights = layout.abilities.map((_, i) => Math.max(1, measure(i, font)));
    total = heights.reduce((sum, h) => sum + h, 0);
    if (total + count * 90 <= available || font <= -45) break;
    font -= 2;
  }
  layout.rulesFontSize = font;
  // Even an exceptionally long draft must stay in the frame. CardConjurer
  // can still shrink an individual paragraph within its assigned area.
  const padding = Math.max(0, (available - total) / count);
  const scale = Math.min(1, available / total);
  let end = 0;
  layout.abilities.forEach((ability, i) => {
    ability.startHeight = Math.round(end);
    end += heights[i] * scale + padding;
    ability.height = Math.round(end) - ability.startHeight;
  });
}
