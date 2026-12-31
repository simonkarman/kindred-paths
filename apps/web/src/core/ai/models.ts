import { ModelIdSchema, type ModelOptions } from '@kindred-paths/shared';

export const defaultModel = () => process.env.KP_AI_MODEL?.trim() || 'claude-sonnet-4-6';

// Only discover models when a composer opens. The server default remains usable
// if discovery is temporarily unavailable. Never switch a paid request to another model.
export async function listModels(): Promise<ModelOptions> {
  const base = { defaultModel: defaultModel(), choices: [] };
  if (process.env.KP_DEMO === 'sample') return { ...base, status: 'sample' };
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ...base, status: 'unconfigured' };
  try {
    const response = await fetch('https://api.anthropic.com/v1/models?limit=100', {
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      cache: 'no-store', signal: AbortSignal.timeout(6000), redirect: 'error',
    });
    if (!response.ok) return { ...base, status: 'unavailable' };
    const { data } = await response.json();
    const choices: ModelOptions['choices'] = [];
    for (const model of data) {
      if (!ModelIdSchema.safeParse(model.id).success || typeof model.display_name !== 'string') continue;
      if (!/^Claude (Haiku|Sonnet|Opus)\b/i.test(model.display_name)) continue;
      choices.push({ id: model.id, label: model.display_name.replace(/^Claude /i, '') });
    }
    return { ...base, choices, status: choices.length ? 'available' : 'unavailable' };
  } catch {
    return { ...base, status: 'unavailable' };
  }
}
