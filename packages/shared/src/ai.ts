import type { SerializedCard } from './serialized-card';
import { z } from 'zod';
import { DraftCardSchema, FieldPatchSchema } from './editor';
export const ModelIdSchema = z.string().max(100).regex(/^claude-[a-z0-9-]+$/);
export type ModelOptions = {
  defaultModel: string;
  choices: { id: string; label: string }[];
  status: 'available' | 'sample' | 'unconfigured' | 'unavailable';
};

export const EditorAIRequestSchema = z
  .object({
    card: DraftCardSchema,
    baseline: DraftCardSchema.optional(),
    isNew: z.boolean().optional(),
    history: z.array(z.object({
      question: z.string().max(8000), answer: z.string().max(12000),
      applied: z.string().max(3000).optional(),
    }).strict()).max(12).optional(),
    revision: z.number().int().nonnegative(),
    face: z.number().int().min(0).max(1),
    model: ModelIdSchema.optional(),
    mode: z.enum(['change', 'options']),
    prompt: z.string().trim().min(1).max(8000),
  })
  .strict();
export type EditorAIRequest = z.infer<typeof EditorAIRequestSchema>;
export const EditorAIResultSchema = z
  .object({
    message: z.string().max(10000),
    options: z
      .array(
        z
          .object({
            label: z.string().min(1).max(120),
            reason: z.string().max(2000),
            patches: z.array(FieldPatchSchema).max(40).default([]),
            card: DraftCardSchema.strict().optional(),
          })
          .strict()
          .refine(o => !!o.card !== !!o.patches.length, 'Give either a full card or patches'),
      )
      .max(6),
  })
  .strict();
export type ScryfallLookup = {
  query: string;
  total: number;
  cards: { name: string; url: string; oracle: string; rarity: string; paperSetDate?: string }[];
  error?: string;
};
type Option = z.infer<typeof EditorAIResultSchema>['options'][number];
export type EditorAIResult = {
  revision: number;
  message: string;
  balanceHash?: string;
  // Historical conversations predate before/after snapshots.
  before?: SerializedCard;
  options: (Omit<Option, 'card'> & { after?: SerializedCard; quick?: boolean })[];
  documents: string[];
  sources?: ScryfallLookup[];
  symbols?: SymbolProposal[];
};

export const symbolRarities = ['common', 'uncommon', 'rare', 'mythic'] as const;
export type SymbolRarity = typeof symbolRarities[number];
export type SymbolProposal = {
  code: string;
  rarity: SymbolRarity;
  version: string;
  action: 'set' | 'hide' | 'remove';
  image?: string;
};
