import {
  canonical, changedProperties, createDraft, updateDraft, validateDraft,
  type FieldPatch, type SerializedCard,
} from '@kindred-paths/shared';

// Both chat modes validate an entire candidate before it can enter draft history.
export function proposeEdit(before: SerializedCard, edit: { card?: SerializedCard; patches?: FieldPatch[] }) {
  const patches = edit.patches ?? [];
  if (!!edit.card === !!patches.length) throw new Error('Provide either a complete card or field patches');
  const after = edit.card ?? updateDraft(createDraft(before), { type: 'patch', patches }).card;
  if (after.cid !== before.cid) throw new Error('Keep the original card ID');
  for (const tag of new Set([...Object.keys(before.tags ?? {}), ...Object.keys(after.tags ?? {})])) {
    if (/^(createdAt$|public$|deleted$|art\/|fs\/)/.test(tag) && before.tags?.[tag] !== after.tags?.[tag])
      throw new Error('Keep the managed tag ' + tag + ' unchanged');
  }
  if (after.faces.some((face, i) => face.art && face.art !== before.faces[i]?.art))
    throw new Error('Choose artwork in the editor');
  if (edit.card && before.faces.some((face, i) => face.art && !after.faces[i]?.art))
    throw new Error('Preserve existing artwork in a redesign');
  const changes = changedProperties(before, after);
  if (!changes.length) throw new Error('Suggestion does not change any fields');
  // A draft can have unfinished fields. Do not introduce any additional issues.
  const existing = new Set(validateDraft(before).map(canonical));
  const errors = validateDraft(after).filter(issue => !existing.has(canonical(issue)));
  if (errors.length) throw new Error(errors.map(e => e.message).join('; '));
  const quick = patches.length === 1 && changes.length === 1 &&
    ['name', 'ruleText', 'manaCost', 'rarity', 'pt', 'loyalty'].includes(patches[0].property);
  return { after, quick };
}

export function correctionFor(response: unknown, error: unknown) {
  // Bound the retry even for large collection replies. Never persist rejected output.
  return {
    problem: 'Previous result was invalid. ' + String(error instanceof Error ? error.message : error).slice(0, 1800),
    rejected: JSON.stringify(response)?.slice(0, 16000),
  };
}
