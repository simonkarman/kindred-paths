'use client';
import { useEffect, useState } from 'react';
import type { ModelOptions } from '@kindred-paths/shared';

let pending: Promise<ModelOptions> | undefined;
function loadModels() {
  pending ??= fetch('/api/ai/models').then(async response => {
    if (!response.ok) throw new Error('Model list unavailable');
    return await response.json() as ModelOptions;
  });
  return pending;
}

export function ModelPicker({ label, value, disabled, onChange }: {
  label: string; value?: string; disabled: boolean; onChange: (value?: string) => void;
}) {
  const [models, setModels] = useState<ModelOptions>();
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    void loadModels().then(data => {
      setModels(data);
      setFailed(data.status === 'unavailable');
    }).catch(() => setFailed(true));
  };
  useEffect(load, []);
  if (models?.status === 'sample') return <span className="model-note">Scripted</span>;
  if (models?.status === 'unconfigured') return <span className="model-note" title="Set ANTHROPIC_API_KEY and restart">Key missing</span>;
  const choices = models?.choices ?? [];
  const name = (id: string) => choices.find(m => m.id === id)?.label ?? id.replace(/^claude-/, '');
  const fallback = models ? name(models.defaultModel) : 'Default';
  return <div className="model-picker">
    <select aria-label={label} title={`${label} · ${value ?? models?.defaultModel ?? 'Default'}`}
      disabled={disabled || !models} value={value ?? ''} onChange={e => onChange(e.target.value || undefined)}>
      <option value="">{fallback} · Default</option>
      {value && !choices.some(m => m.id === value) && <option value={value}>{name(value)}</option>}
      {['Haiku', 'Sonnet', 'Opus'].map((family, i) => {
        const group = choices.filter(m => m.label.startsWith(family));
        return group.length > 0 && <optgroup key={family} label={['Quick edits', 'Everyday work', 'Complex reviews'][i]}>
          {group.map(m => <option value={m.id} key={m.id}>{m.label}</option>)}
        </optgroup>;
      })}
    </select>
    {failed && <button type="button" onClick={() => { pending = undefined; load(); }}>Retry models</button>}
  </div>;
}
