import {
  type ScryfallLookup,
  EditorAIRequestSchema,
  EditorAIResultSchema,
  createDraft,
  updateDraft,
  validateDraft,
  changedProperties,
  type EditorAIRequest,
  type EditorAIResult,
} from '@kindred-paths/shared';
import { anthropicProvider, cardAIInstructions, listDesignDocuments, type AIProvider } from './provider';
import { OperationError } from '../operations';

/** Transient: no chat, prompt, candidate or result is written to storage. */
export async function requestEditorAI(
  raw: EditorAIRequest,
  provider: AIProvider = anthropicProvider,
  signal?: AbortSignal,
): Promise<EditorAIResult> {
  const input = EditorAIRequestSchema.parse(raw),
    documents: string[] = [],
    sources: ScryfallLookup[] = [];
  if (!input.card.faces[input.face]) throw new OperationError('Active face does not exist');
  if (input.baseline && input.baseline.cid !== input.card.cid)
    throw new OperationError('The baseline must belong to this card.');
  const changedFields = input.baseline ? changedProperties(input.baseline, input.card) : undefined;
  const initialErrors = validateDraft(input.card).map((e) => JSON.stringify(e));
  const availableDocuments = await listDesignDocuments(
    typeof input.card.tags?.set === 'string' ? input.card.tags.set : undefined,
  );
  let correction = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await provider({
      kind: 'editor',
      model: input.model,
      system:
        cardAIInstructions +
        '\nReturn {message:string,options:[{label:string,reason:string,patches:FieldPatch[]}]}. ' +
        'For change mode, return one option; for options mode return 2-5 different suggestions. ' +
        'You may return no options to answer a question. Only this current draft is an existing-card edit target.',
      prompt: JSON.stringify({ ...input, changedFields, validationIssues: validateDraft(input.card),
        mainCardIds: [input.card.cid], availableDocuments, correction }),
      signal,
      documents,
      sources,
    });
    try {
      const parsed = EditorAIResultSchema.parse(result);
      if (input.mode === 'change' && parsed.options.length > 1)
        throw new Error('Change mode must have at most one option');
      for (const option of parsed.options) {
        const next = updateDraft(createDraft(input.card), { type: 'patch', patches: option.patches });
        if (!changedProperties(input.card, next.card).length)
          throw new Error('Suggestion does not change any fields');
        const errors = validateDraft(next.card).filter((e) => !initialErrors.includes(JSON.stringify(e)));
        if (errors.length) throw new Error(errors.map((e) => e.message).join('; '));
      }
      return { ...parsed, revision: input.revision, documents: [...new Set(documents)], sources };
    } catch (error) {
      correction = `Previous result was invalid: ${(error as Error).message}. Correct the response.`;
    }
  }
  throw new OperationError(
    'AI suggestions did not pass card validation. Your draft is unchanged. Try a more specific request.',
    422,
    'ai_invalid_response',
  );
}
