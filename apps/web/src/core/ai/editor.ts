import {
  type ScryfallLookup, type SymbolProposal,
  EditorAIRequestSchema,
  EditorAIResultSchema,
  validateDraft,
  changedProperties,
  type EditorAIRequest,
  type EditorAIResult,
} from '@kindred-paths/shared';
import { anthropicProvider, cardAIInstructions, listDesignDocuments, type AIProvider } from './provider';
import { correctionFor, proposeEdit } from './proposals';
import { referencedChats } from './archive';
import { balanceHash, balanceInstructions, balanceRequest, canStamp, researchBalance } from './balance';
import { OperationError } from '../operations';

/** Transient: no chat, prompt, candidate or result is written to storage. */
export async function requestEditorAI(
  raw: EditorAIRequest,
  provider: AIProvider = anthropicProvider,
  signal?: AbortSignal,
): Promise<EditorAIResult> {
  const input = EditorAIRequestSchema.parse(raw),
    documents: string[] = [],
    symbols: SymbolProposal[] = [], sources: ScryfallLookup[] = [];
  if (!input.card.faces[input.face]) throw new OperationError('Active face does not exist');
  if (input.baseline && input.baseline.cid !== input.card.cid)
    throw new OperationError('The baseline must belong to this card.');
  const changedFields = input.baseline ? changedProperties(input.baseline, input.card) : undefined;
  const availableDocuments = await listDesignDocuments(
    typeof input.card.tags?.set === 'string' ? input.card.tags.set : undefined,
  );
  const balance = balanceRequest(input.prompt);
  if (balance) {
    if (validateDraft(input.card).length) throw new OperationError('Resolve the card errors before checking balance.');
    sources.push(...await researchBalance(input.card, signal));
  }
  const references = await referencedChats(input.prompt);
  let correction: ReturnType<typeof correctionFor> | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await provider({
      kind: 'editor',
      model: input.model,
      system:
        cardAIInstructions + (balance ? balanceInstructions() : '') +
        '\nReturn {message:string,options:[{label:string,reason:string,patches?:FieldPatch[],card?:CompleteCard}]}. ' +
        (balance ? 'Leave options empty. ' : 'For change mode, return one option; for options mode return 2-5 different suggestions. ') +
        'You may return no options to answer a question. Only this current draft is an existing-card edit target.',
      prompt: JSON.stringify({ ...input, recentComparisons: balance ? sources : undefined, references, changedFields,
        validationIssues: validateDraft(input.card),
        mainCardIds: [input.card.cid], availableDocuments, correction }),
      signal,
      documents,
      sources, symbols,
    });
    try {
      const parsed = EditorAIResultSchema.parse(result);
      if (balance) {
        if (!parsed.message.trim()) throw new Error('Explain the balance review');
        const eligible = canStamp(parsed.message, sources, input.card);
        const evidence = sources.some(source => !source.error && source.cards.length);
        return {
          message: evidence ? parsed.message : 'Inconclusive. No recent Scryfall comparisons were available.',
          balanceHash: eligible ? balanceHash(input.card) : undefined,
          options: [], revision: input.revision, before: input.card, documents, sources,
        };
      }
      if (input.mode === 'change' && parsed.options.length > 1)
        throw new Error('Change mode must have at most one option');
      if (!parsed.message.trim() && !parsed.options.length) throw new Error('Answer the question or propose an edit');
      const options = parsed.options.map(option => {
        const { label, reason, patches } = option;
        return { label, reason, patches, ...proposeEdit(input.card, option) };
      });
      return { message: parsed.message, options, before: options.length ? input.card : undefined,
        revision: input.revision, documents: [...new Set(documents)], sources, symbols };
    } catch (error) {
      correction = correctionFor(result, error);
    }
  }
  throw new OperationError(
    'AI suggestions did not pass card validation. Your draft is unchanged. Try a more specific request.',
    422,
    'ai_invalid_response',
  );
}
