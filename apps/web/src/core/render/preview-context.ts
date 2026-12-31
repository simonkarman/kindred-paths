import { getSetMetadataForCard } from '@kindred-paths/renderer/cardconjurer/set-metadata';
import type { SerializedCard } from '@kindred-paths/shared';
/** Resolve collection-specific inputs once, independently of any HTTP or editor. */
export function getPreviewContext(card: Pick<SerializedCard, 'tags' | 'rarity'>) {
  return [getSetMetadataForCard(card)];
}
