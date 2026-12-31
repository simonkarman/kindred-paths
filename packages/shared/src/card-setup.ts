import { z } from 'zod';
import { Card, cardLayouts, type CardLayout } from './card';
import type { SerializedCardFace } from './serialized-card-face';

const presets = ['Creature', 'Human', 'Artifact', 'Equipment', 'Artifact Creature', 'Enchantment', 'Land', 'Instant', 'Sorcery'] as const;
type Preset = typeof presets[number];
const face = z.object({ preset: z.enum(presets), name: z.string().trim().max(120) }).strict();
export const CardSetupSchema = z.object({ layout: z.enum(cardLayouts), faces: z.array(face).min(1).max(2) }).strict();
export type CardSetup = z.infer<typeof CardSetupSchema>;

export function facePresets(layout: CardLayout, index: number) {
  if (layout === 'adventure' && index === 1) return ['Sorcery', 'Instant'] as const;
  if (layout === 'transform' || layout === 'adventure') return presets.slice(0, -2);
  return presets;
}

export function presetType(preset: Preset): Pick<SerializedCardFace, 'types' | 'subtypes'> {
  switch (preset) {
    case 'Equipment': return { types: ['artifact'], subtypes: ['equipment'] };
    case 'Human': return { types: ['creature'], subtypes: ['human'] };
    case 'Artifact Creature': return { types: ['artifact', 'creature'], subtypes: [] };
    default: return { types: [preset.toLowerCase() as Lowercase<typeof preset>], subtypes: [] };
  }
}

/** Start from the layout defaults so transform backs keep their color indicator and no cost. */
export function cardFromSetup(setup: CardSetup) {
  const card = Card.new(setup.layout).toJson();
  if (setup.faces.length !== card.faces.length) throw new Error('Choose a type for every face.');
  card.faces.forEach((f, index) => {
    const { preset, name } = setup.faces[index];
    if (!facePresets(setup.layout, index).some(p => p === preset)) throw new Error('Invalid type for this face.');
    Object.assign(f, presetType(preset));
    if (name.trim()) f.name = name.trim();
    if (setup.layout === 'adventure' && index) f.subtypes = ['adventure'];
    if (!f.types.includes('creature')) delete f.pt;
    if (f.types.includes('land')) delete f.manaCost;
  });
  return new Card(card).toJson();
}
