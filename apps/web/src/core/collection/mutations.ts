import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  CardIdSchema,
  SerializedCardSchema,
  computeCardSlug,
  computeFilename,
  requireValidCard,
  type SerializedCard,
} from '@kindred-paths/shared';
import { balanceHash } from '../ai/balance';
import { getCardsDir, getWorkspaceDir } from '../config';
import { OperationError } from '../operations';
import { contentVersion, withOperationLock, writeAtomic } from '../storage';
import { findCardFilename, invalidateCards } from './cards';

export type VersionedCard = { card: SerializedCard; version: string };
export async function readVersionedCard(cid: string): Promise<VersionedCard | undefined> {
  CardIdSchema.parse(cid);
  const filename = await findCardFilename(cid);
  if (!filename) return undefined;
  const path = join(getCardsDir(), filename);
  if ((await lstat(path)).isSymbolicLink()) throw new OperationError('Card files must not be symbolic links');
  const text = await readFile(path, 'utf8');
  return { card: SerializedCardSchema.parse({ ...JSON.parse(text), cid }), version: contentVersion(text) };
}
/** Explicit full-card save. null means create-only; an existing card requires its exact disk version. */
export async function saveCard(input: {
  card: SerializedCard;
  expectedVersion: string | null;
}): Promise<VersionedCard> {
  const card = structuredClone(requireValidCard(input.card));
  if (card.tags?.balanced !== undefined && card.tags.balanced !== balanceHash(card))
    delete card.tags.balanced;
  if (input.expectedVersion !== null && typeof input.expectedVersion !== 'string')
    throw new OperationError('A disk version is required');
  for (const face of card.faces)
    if (
      face.art &&
      (face.art.startsWith('/') || face.art.split(/[\\/]/).includes('..') || face.art.includes('://'))
    )
      throw new OperationError('Artwork must be a relative collection art reference');
  return withOperationLock(`${getCardsDir()}:${card.cid}`, async () => {
    const current = await readVersionedCard(card.cid);
    if ((current?.version ?? null) !== input.expectedVersion)
      throw new OperationError(
        'This card changed on disk. Your draft is kept; compare or reload the saved version before saving.',
        409,
        'version_conflict',
      );
    if (!current && card.faces.some((f) => ['New Card', 'Other Side'].includes(f.name)))
      throw new OperationError('Give each face a name before creating the card');
    const filename = (await findCardFilename(card.cid)) ?? computeFilename(computeCardSlug(card), card.cid);
    // Keep existing filenames stable: identity is cid, and no rename transaction is needed for a name edit.
    const { cid, ...json } = card;
    void cid;
    // A save may never be committed. Preserve the exact predecessor before overwriting it.
    if (current) {
      const archived = join(getWorkspaceDir(), 'card-versions', cid, current.version + '.json');
      await writeAtomic(archived, { at: new Date().toISOString(), card: current.card });
    }
    await writeAtomic(join(getCardsDir(), filename), json);
    invalidateCards();
    return (await readVersionedCard(card.cid))!;
  });
}
