/** Isomorphic draft operations. React, HTTP handlers and AI use this same contract. */
import { z } from 'zod';
import { Card } from './card';
import { filterCardsBasedOnSearch } from './card-filterer';
import { CardFace, tryParseLoyaltyAbility, ruleVariants } from './card-face';
import { Layout } from './layout';
import { generateCardId } from './card-id';
import { SerializedCardSchema, type SerializedCard } from './serialized-card';
import { SerializedCardFaceSchema, type SerializedCardFace } from './serialized-card-face';
import { AutoReminderText, type SerializableKeyword } from './mechanics';

export const editorProperties = [
  'layout',
  'rarity',
  'collectorNumber',
  'tags',
  'types',
  'subtypes',
  'pt',
  'loyalty',
  'manaCost',
  'givenColors',
  'rules',
  'supertype',
  'name',
  'art',
  'setting',
  'artFocus',
] as const;
export type EditorProperty = (typeof editorProperties)[number];
export const editorTypes = [
  'enchantment',
  'artifact',
  'creature',
  'land',
  'instant',
  'sorcery',
  'planeswalker',
] as const;
const faceDraftSchema = SerializedCardFaceSchema.extend({
  name: z.string(),
  art: z.string().optional(),
  rules: z.array(z.object({ variant: z.enum(ruleVariants), content: z.string() })).optional(),
});
export const DraftCardSchema = SerializedCardSchema.extend({ faces: z.array(faceDraftSchema).min(1).max(2) });
export type FieldPatch = {
  property: EditorProperty | 'ruleText';
  face?: number;
  ruleIndex?: number;
  value?: unknown;
};
export const FieldPatchSchema = z
  .object({
    property: z.enum([...editorProperties, 'ruleText']),
    face: z.number().int().min(0).max(1).optional(),
    ruleIndex: z.number().int().nonnegative().optional(),
    value: z.unknown().optional(),
  })
  .strict();
type Snapshot = { card: SerializedCard; stash: Record<string, unknown> };
export type DraftSession = Snapshot & {
  baseline: SerializedCard;
  version: string | null;
  revision: number;
  isNew: boolean;
  past: Snapshot[];
  future: Snapshot[];
  notice: string[];
  lastEdit?: { key: string; at: number };
};
export type DraftCommand =
  | { type: 'set'; patch: FieldPatch; coalesce?: string; at?: number }
  | { type: 'patch'; patches: FieldPatch[] }
  | { type: 'revert'; property: EditorProperty; face?: number }
  | { type: 'replace'; card: SerializedCard }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'revertAll' };

export function canonical(value: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sort)
      : v && typeof v === 'object'
        ? Object.fromEntries(
          Object.entries(v)
            .filter(([, x]) => x !== undefined)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, x]) => [k, sort(x)]),
        )
        : v;
  return JSON.stringify(sort(value)) ?? 'undefined';
}
export function isDraftDirty(s: DraftSession): boolean {
  return s.isNew || canonical(s.card) !== canonical(s.baseline);
}
export function createDraft(card = Card.new('normal').toJson(), version: string | null = null): DraftSession {
  const parsed = DraftCardSchema.parse(card);
  return {
    card: parsed,
    baseline: structuredClone(parsed),
    version,
    isNew: version === null,
    revision: 0,
    stash: {},
    past: [],
    future: [],
    notice: [],
  };
}
export function cloneDraft(card: SerializedCard): DraftSession {
  return createDraft({
    ...structuredClone(card),
    cid: generateCardId(),
    collectorNumber: card.collectorNumber + 1,
    tags: { ...card.tags, ...Card.defaultTags(), deleted: undefined, public: undefined },
  });
}
export function savedDraft(s: DraftSession, card: SerializedCard, version: string): DraftSession {
  if (s.card.cid !== card.cid) throw new Error('Save identity mismatch');
  return {
    ...s,
    baseline: structuredClone(card),
    version,
    isNew: false,
    revision: s.revision + 1,
    lastEdit: undefined,
    notice: ['Saved to collection'],
  };
}

/** An explicit comparison decision. Keeping the draft rebases Save, never silently merges fields. */
export function rebaseDraft(
  s: DraftSession,
  saved: SerializedCard,
  version: string,
  keepDraft: boolean,
): DraftSession {
  const next = keepDraft ? s : updateDraft(s, { type: 'replace', card: saved });
  return {
    ...savedDraft(next, saved, version),
    notice: [
      keepDraft ? 'Saved baseline updated; your draft is kept for explicit Save' : 'Loaded the saved version',
    ],
  };
}
export function propertyValue(card: SerializedCard, property: EditorProperty, face = 0): unknown {
  if (property === 'types') return { types: card.faces[face]?.types, isToken: card.isToken };
  if (property === 'setting') return card.tags?.[face === 1 ? 'setting-back' : 'setting'];
  if (property === 'artFocus') return card.tags?.['art/focus'];
  if (['layout', 'rarity', 'collectorNumber', 'tags'].includes(property)) return card[property as 'layout'];
  return card.faces[face]?.[property as keyof SerializedCardFace];
}
export function changedProperties(before: SerializedCard, after: SerializedCard): string[] {
  const changes: string[] = [];
  for (const p of editorProperties) {
    const wide = ['layout', 'rarity', 'collectorNumber', 'tags', 'artFocus'].includes(p);
    for (let f = 0; f < (wide ? 1 : Math.max(before.faces.length, after.faces.length)); f += 1) {
      if (canonical(propertyValue(before, p, f)) !== canonical(propertyValue(after, p, f)))
        changes.push(wide ? p : `${new Layout(after.faces[f] ? after.layout : before.layout).faceLabel(f)} · ${p}`);
    }
  }
  return changes;
}

const dependent = ['manaCost', 'givenColors', 'pt', 'loyalty', 'subtypes', 'supertype'] as const;
const permanent = (f: SerializedCardFace) =>
  f.types.some((t) => ['creature', 'artifact', 'enchantment', 'land'].includes(t));
function assign(o: object, key: string, value: unknown) {
  const target = o as Record<string, unknown>;
  if (value === undefined || value === null) delete target[key];
  else target[key] = structuredClone(value);
}
function remember(s: Snapshot, key: string, value: unknown) {
  if (value !== undefined) s.stash[key] = structuredClone(value);
}

/** Repair dependencies only for a conversion, never for unrelated text edits. */
function repair(s: Snapshot, old: SerializedCard, property: EditorProperty, faceIndex: number) {
  const c = s.card;
  if (!['layout', 'types', 'subtypes', 'supertype'].includes(property)) return;
  const tokenChanged = c.isToken !== old.isToken;
  if (tokenChanged) {
    if (c.isToken) {
      remember(s, 'pre-token', old);
      c.layout = 'normal';
      c.rarity = 'common';
    } else {
      const previous = s.stash['pre-token'] as SerializedCard | undefined;
      if (previous) {
        c.rarity = previous.rarity;
        c.faces[0].manaCost = previous.faces[0].manaCost;
        c.faces[0].givenColors = previous.faces[0].givenColors;
      }
    }
  }
  if (property === 'layout' && c.layout !== 'normal' && c.isToken) {
    delete c.isToken;
    c.faces[0].givenColors = undefined;
  }
  if (old.faces[1] && (c.layout !== old.layout || c.isToken)) {
    remember(s, `secondary:${old.layout}`, old.faces[1]);
    remember(s, 'secondary', old.faces[1]);
  }
  if (c.layout === 'normal') c.faces = [c.faces[0]];
  else if (c.faces.length < 2 || c.layout !== old.layout) {
    c.faces[1] = structuredClone(
      (s.stash[`secondary:${c.layout}`] ??
        c.faces[1] ??
        s.stash.secondary ??
        new Layout(c.layout).defaultFaces()[1]) as SerializedCardFace,
    );
  }
  c.faces.forEach((f, i) => {
    const prior = old.faces[i];
    const key = `face:${i}`;
    const beforeRepair = structuredClone(f);
    const conversion = property === 'layout' || tokenChanged || i === faceIndex;
    if (!conversion) return;
    const oldTypes = prior?.types ?? [];
    if (prior && canonical(oldTypes) !== canonical(f.types)) {
      remember(s, `${key}:type:${oldTypes.join(',')}`, prior);
      const cached = s.stash[`${key}:type:${f.types.join(',')}`] as SerializedCardFace | undefined;
      if (cached)
        for (const p of dependent) {
          if (
            f[p] === undefined ||
            (Object.hasOwn(s.stash, `auto:${key}:${p}`) &&
              canonical(f[p]) === canonical(s.stash[`auto:${key}:${p}`]))
          )
            assign(f, p, cached[p]);
        }
    }
    if (c.isToken) {
      f.types = f.types.filter((t) =>
        ['enchantment', 'artifact', 'creature', 'land'].includes(t),
      ) as SerializedCardFace['types'];
    }
    if (c.layout !== 'normal')
      f.types = f.types.filter((t) => t !== 'planeswalker') as SerializedCardFace['types'];
    if (!f.types.length) f.types = ['creature'];
    if ((c.layout === 'transform' || (c.layout === 'adventure' && i === 0)) && !permanent(f))
      f.types = ['creature'];
    if (c.layout === 'adventure' && i === 1) {
      if (permanent(f)) f.types = ['sorcery'];
      f.subtypes = ['adventure'];
      delete f.supertype;
    }
    const exclusive = f.types.find((t) => ['instant', 'sorcery', 'planeswalker'].includes(t));
    f.types = exclusive
      ? [exclusive]
      : (editorTypes.filter((t) => f.types.includes(t)) as SerializedCardFace['types']);
    const pw = f.types.includes('planeswalker');
    if (pw && !oldTypes.includes('planeswalker')) remember(s, `${key}:pre-pw`, prior ?? f);
    if (!pw && oldTypes.includes('planeswalker')) {
      const cached = s.stash[`${key}:pre-pw`] as SerializedCardFace | undefined;
      if (f.name === `${cached?.name}, Planeswalker`) f.name = cached!.name;
      else if (!cached && f.name.endsWith(', Planeswalker')) f.name = f.name.slice(0, -14);
      f.rules = f.rules?.filter(
        (r, n, all) =>
          !tryParseLoyaltyAbility(r).success &&
          !(r.variant === 'inline-reminder' && n > 0 && tryParseLoyaltyAbility(all[n - 1]).success),
      );
      if (cached) {
        f.subtypes = cached.subtypes;
        f.supertype = cached.supertype;
        const lost = (cached.rules ?? []).filter(
          (r) => !['keyword', 'ability', 'inline-reminder'].includes(r.variant),
        );
        f.rules = [
          ...lost.filter((r) => r.variant === 'card-type-reminder'),
          ...(f.rules ?? []),
          ...lost.filter((r) => r.variant === 'flavor'),
        ];
      }
    }
    const hasPT =
      f.types.includes('creature') || (f.types.includes('artifact') && f.subtypes?.includes('vehicle'));
    if (hasPT)
      f.pt ??= structuredClone(
        (s.stash[`${key}:pt`] as SerializedCardFace['pt']) ?? { power: 2, toughness: 2 },
      );
    else {
      remember(s, `${key}:pt`, f.pt);
      delete f.pt;
    }
    const noMana = c.isToken || f.types.includes('land') || (c.layout === 'transform' && i === 1);
    if (noMana) {
      remember(s, `${key}:mana`, f.manaCost);
      delete f.manaCost;
      if (c.isToken || (c.layout === 'transform' && i === 1)) f.givenColors ??= [];
    } else {
      f.manaCost ??= structuredClone(
        (s.stash[`${key}:mana`] as SerializedCardFace['manaCost']) ?? { generic: 1 },
      );
      delete f.givenColors;
    }
    if (
      f.supertype === 'basic' &&
      (f.types.length !== 1 || f.types[0] !== 'land' || c.layout !== 'normal' || c.isToken)
    )
      delete f.supertype;
    if (f.supertype === 'basic') c.rarity = 'common';
    if (
      (f.types.includes('instant') || f.types.includes('sorcery')) &&
      !(c.layout === 'adventure' && i === 1)
    ) {
      remember(s, `${key}:subtypes`, f.subtypes);
      f.subtypes = [];
    }
    if (pw) {
      delete f.pt;
      f.supertype = 'legendary';
      f.subtypes = undefined;
      f.loyalty ??= 3;
      if (!f.name.includes(',')) f.name += ', Planeswalker';
      f.rules = (f.rules ?? []).filter((r) => ['keyword', 'ability', 'inline-reminder'].includes(r.variant));
      if (!f.rules.some((r) => tryParseLoyaltyAbility(r).success))
        f.rules.push({ variant: 'ability', content: '+1: Add one mana of any color.' });
    } else {
      delete f.loyalty;
      f.subtypes ??= [];
    }
    for (const p of dependent)
      if (canonical(beforeRepair[p]) !== canonical(f[p])) {
        s.stash[`auto:${key}:${p}`] = structuredClone(f[p]);
      }
    if (!prior && !s.stash[`baseline:${i}`]) remember(s, `baseline:${i}`, f);
  });
}

function applyPatch(s: Snapshot, raw: FieldPatch) {
  const patch = FieldPatchSchema.parse(raw);
  const old = structuredClone(s.card),
    { property, value } = patch,
    i = patch.face ?? 0;
  const f = s.card.faces[i];
  if (!f) throw new Error('That face does not exist');
  delete s.stash[`auto:face:${i}:${property}`];
  if (property === 'ruleText') {
    const rule = f.rules?.[patch.ruleIndex ?? -1];
    if (!rule || typeof value !== 'string') throw new Error('Choose an existing rule block');
    rule.content =
      rule.variant === 'keyword' ? value.replace(/\r?\n/g, ' ').toLowerCase() : value.replace(/\r?\n/g, ' ');
  } else if (property === 'setting' || property === 'artFocus') {
    s.card.tags ??= {};
    assign(
      s.card.tags,
      property === 'artFocus' ? 'art/focus' : i === 1 ? 'setting-back' : 'setting',
      value === '' ? undefined : value,
    );
  } else if (property === 'types') {
    const types = z
      .object({ types: faceDraftSchema.shape.types, isToken: z.literal(true).optional() })
      .strict()
      .parse(value);
    f.types = types.types;
    s.card.isToken = types.isToken;
  } else if (['layout', 'rarity', 'collectorNumber', 'tags'].includes(property))
    assign(s.card, property, value);
  else assign(f, property, value);
  // Validate shape before using conversion methods on untrusted values. Incomplete text is allowed.
  s.card = DraftCardSchema.parse(s.card);
  if (property !== 'ruleText') repair(s, old, property, i);
  s.card = DraftCardSchema.parse(s.card);
}

export function updateDraft(state: DraftSession, command: DraftCommand): DraftSession {
  const current: Snapshot = { card: structuredClone(state.card), stash: structuredClone(state.stash) };
  if (command.type === 'undo' || command.type === 'redo') {
    const from = command.type === 'undo' ? state.past : state.future;
    if (!from.length) return state;
    const target = structuredClone(from[from.length - 1]);
    return {
      ...state,
      ...target,
      revision: state.revision + 1,
      lastEdit: undefined,
      notice: [command.type === 'undo' ? 'Undid last change' : 'Redid change'],
      past: command.type === 'undo' ? state.past.slice(0, -1) : [...state.past, current],
      future: command.type === 'undo' ? [...state.future, current] : state.future.slice(0, -1),
    };
  }
  const next = structuredClone(current);
  if (command.type === 'replace' || command.type === 'revertAll') {
    const card = command.type === 'replace' ? command.card : state.baseline;
    if (card.cid !== state.card.cid) throw new Error('A draft cannot change its identity');
    next.card = DraftCardSchema.parse(card);
    if (command.type === 'revertAll') next.stash = {};
  } else if (command.type === 'revert') {
    const baseline = structuredClone(state.baseline);
    const face = command.face ?? 0;
    if (!baseline.faces[face] && state.stash[`baseline:${face}`]) {
      baseline.faces[face] = structuredClone(state.stash[`baseline:${face}`] as SerializedCardFace);
    }
    applyPatch(next, {
      property: command.property,
      face: command.face,
      value: propertyValue(baseline, command.property, command.face),
    });
  } else
    for (const patch of command.type === 'patch' ? command.patches : [command.patch]) applyPatch(next, patch);
  if (canonical(next.card) === canonical(current.card)) return state;
  if (command.type !== 'revertAll' && next.card.tags?.balanced && next.card.tags.balanced === current.card.tags?.balanced)
    delete next.card.tags.balanced;
  const at = command.type === 'set' ? (command.at ?? Date.now()) : Date.now();
  const key = command.type === 'set' ? command.coalesce : undefined;
  const coalesce = key && state.lastEdit?.key === key && at - state.lastEdit.at < 700;
  const conversion =
    command.type === 'revert' ||
    (command.type === 'set' && ['types', 'layout', 'subtypes', 'supertype'].includes(command.patch.property));
  return {
    ...state,
    ...next,
    revision: state.revision + 1,
    past: coalesce ? state.past : [...state.past, current].slice(-100),
    future: [],
    lastEdit: key ? { key, at } : undefined,
    notice: conversion ? changedProperties(current.card, next.card).map((p) => `Adjusted ${p}`) : [],
  };
}

export type DraftIssue = { face?: number; property: EditorProperty; message: string };
export function validateDraft(card: SerializedCard): DraftIssue[] {
  const parsed = SerializedCardSchema.safeParse(card);
  if (!parsed.success)
    return parsed.error.issues.map((e) => ({
      face: e.path[0] === 'faces' ? Number(e.path[1]) : undefined,
      property: (e.path[0] === 'faces' ? e.path[2] : e.path[0]) as EditorProperty,
      message: e.message,
    }));
  const issues: DraftIssue[] = [];
  const locate = (message: string): EditorProperty =>
    /rule|reminder|keyword|abilit|flavor|reference|quote|emdash|bullet/.test(message)
      ? 'rules'
      : /power|toughness|P\/T/.test(message)
        ? 'pt'
        : /mana/.test(message)
          ? 'manaCost'
          : /loyalty/.test(message)
            ? 'loyalty'
            : /name/.test(message)
              ? 'name'
              : /rarity/.test(message)
                ? 'rarity'
                : /subtype/.test(message)
                  ? 'subtypes'
                  : /super/.test(message)
                    ? 'supertype'
                    : 'types';
  // Evaluate each face so one invalid face does not hide errors on the other.
  const view = Object.assign(Object.create(Card.prototype), {
    ...card,
    tags: card.tags ?? {},
    layout: new Layout(card.layout),
  }) as Card;
  Object.assign(view, { faces: card.faces.map((f, i) => new CardFace(f, view, i)) });
  view.faces.forEach((f, i) => {
    try {
      f.validate();
    } catch (e) {
      const message = String((e as Error).message);
      issues.push({ face: i, property: locate(message), message });
    }
  });
  try {
    new Card(parsed.data);
  } catch (e) {
    const message = (e as Error).message;
    if (!issues.some((i) => i.message === message)) issues.push({ property: 'layout', message });
  }
  return issues;
}
export function requireValidCard(card: SerializedCard): SerializedCard {
  const parsed = SerializedCardSchema.parse(card),
    errors = validateDraft(parsed);
  if (errors.length)
    throw new Error(
      errors.map((e) => `${e.face === undefined ? 'Card' : `Face ${e.face + 1}`}: ${e.message}`).join('; '),
    );
  return parsed;
}
export function reminderFor(
  card: SerializedCard,
  face: number,
  index: number,
  keywords: SerializableKeyword[],
): string | undefined {
  const previous = card.faces[face]?.rules?.[index - 1];
  if (!previous) return undefined;
  const reminders = new AutoReminderText(keywords);
  return previous.variant === 'keyword'
    ? reminders.standaloneFor(previous.content)
    : previous.variant === 'ability'
      ? reminders.inlineFor(previous.content) || undefined
      : undefined;
}
export function subtypeSuggestions(types: string[]): string[] {
  if (types.length !== 1) return [];
  return (
    {
      creature:
        'human merfolk vampire zombie goblin elf angel sphinx demon dragon hydra fox cat whale turtle bat scorpion ' +
        'goat phoenix wolf boar rabbit bird cleric advisor scout wizard rogue elder warlock knight mercenary ' +
        'shaman berserker artificer druid archer smith',
      artifact: 'equipment vehicle',
      enchantment: 'aura curse',
      land: 'plains island swamp mountain forest',
      instant: 'adventure',
      sorcery: 'adventure',
    }[types[0]] ?? ''
  )
    .split(' ')
    .filter(Boolean);
}

export type EditorContext = { title?: string; query: string };
/** Advisory set-fit diagnostic. Saving remains governed by card validation. */
export function editorContextFeedback(card: SerializedCard, context: EditorContext): string {
  try {
    return filterCardsBasedOnSearch([card], context.query).length
      ? 'Fits ' + (context.title ?? context.query)
      : 'Outside ' + (context.title ?? context.query);
  } catch {
    return 'Set-fit check is unavailable until this draft and query are valid.';
  }
}
