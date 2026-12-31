import type { SerializedCard } from '@kindred-paths/shared';

export const artControls = {
  zoom: { label: 'Zoom', min: 100, max: 250, initial: 100 },
  x: { label: 'Horizontal', min: -35, max: 35, initial: 0 },
  y: { label: 'Vertical', min: -35, max: 35, initial: 0 },
  rotate: { label: 'Rotation', min: -20, max: 20, initial: 0 },
};
export type ArtPlacement = Record<keyof typeof artControls, number>;
export const placementTag = (face: number, field: keyof ArtPlacement) =>
  (face ? 'art/back/' : 'art/') + field;

export function readPlacement(tags: SerializedCard['tags'], face: number): ArtPlacement {
  const value = (field: keyof ArtPlacement) => {
    const { min, max, initial } = artControls[field];
    const raw = tags?.[placementTag(face, field)];
    return typeof raw === 'number' && Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : initial;
  };
  return { zoom: value('zoom'), x: value('x'), y: value('y'), rotate: value('rotate') };
}

export type ArtFit = { artX: number; artY: number; artZoom: number; artRotate: number };
type Size = { width: number; height: number };

// Card Conjurer rotates around the top left. Translate the transformed center
// back to its fitted position before applying offsets in percent of card size.
export function positionArt(fit: ArtFit, image: Size, card: Size, placement?: ArtPlacement): ArtFit {
  if (!placement) return fit;
  const { zoom, rotate, x, y } = placement;
  const w = image.width * fit.artZoom / 2, h = image.height * fit.artZoom / 2;
  const angle = rotate * Math.PI / 180, factor = zoom / 100;
  const c = factor * Math.cos(angle), s = factor * Math.sin(angle);
  return {
    artX: fit.artX + x / 100 + (w - c * w + s * h) / card.width,
    artY: fit.artY + y / 100 + (h - s * w - c * h) / card.height,
    artZoom: fit.artZoom * factor,
    artRotate: rotate,
  };
}
