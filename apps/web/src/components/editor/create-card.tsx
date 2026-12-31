'use client';
import { useState } from 'react';
import { ArrowRight, BookOpen, RectangleVertical, Repeat2, Split } from 'lucide-react';
import { Layout, cardLayouts, facePresets, type CardSetup } from '@kindred-paths/shared';
import { EditorDialog } from './dialog';
import './create-card.css';

const choices = {
  normal: [RectangleVertical, 'Normal', 'One printed face'],
  transform: [Repeat2, 'Transform', 'Turn over to transform'],
  modal: [Split, 'Modal', 'Play either side'],
  adventure: [BookOpen, 'Adventure', 'A permanent and a spell on one side'],
} as const;

export function CreateCard({ close, create }: {
  close: () => void; create: (setup: CardSetup) => Promise<void> | void;
}) {
  const [setup, setSetup] = useState<CardSetup>({ layout: 'normal', faces: [{ name: '', preset: 'Creature' }] });
  const [details, setDetails] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const update = (index: number, patch: Partial<CardSetup['faces'][number]>) =>
    setSetup(s => ({ ...s, faces: s.faces.map((f, i) => index === i ? { ...f, ...patch } : f) }));
  const submit = async () => {
    if (!details) return setDetails(true);
    if (pending) return;
    setPending(true);
    try {
      await create(setup);
      close();
    } catch (e) {
      setError((e as Error).message);
      setPending(false);
    }
  };
  return <EditorDialog title="Create card" onClose={() => { if (!pending) close(); }}>
    <form className="card-setup" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <p>Step {details ? 2 : 1} of 2 · {details ? choices[setup.layout][1] + ' layout' : 'Choose a layout'}</p>
      {!details ? <div className="setup-layouts">
        {cardLayouts.map(layout => {
          const [Icon, title, description] = choices[layout];
          return <button type="button" key={layout} aria-pressed={layout === setup.layout}
            onClick={() => setSetup({ layout, faces: new Layout(layout).defaultFaces().map((_, i) => {
              const presets = facePresets(layout, i);
              const old = setup.faces[i];
              return { name: old?.name ?? '', preset: presets.find(p => p === old?.preset) ?? presets[0] };
            }) })}>
            <Icon size={20} strokeWidth={1.5} />
            <strong>{title}</strong><small>{description}</small>
          </button>;
        })}
      </div> : setup.faces.map(({ name, preset }, index) => {
        const label = setup.layout === 'normal' ? 'Card' : new Layout(setup.layout).faceLabel(index);
        return <fieldset key={label}>
          <legend>{label}</legend>
          <input aria-label={label + ' name'} value={name} placeholder="Name (optional)" maxLength={120}
            onChange={e => update(index, { name: e.target.value })} />
          <div className="setup-types">{facePresets(setup.layout, index).map(p =>
            <button type="button" key={p} aria-pressed={preset === p} onClick={() => update(index, { preset: p })}>{p}</button>)}</div>
          <small>{preset === 'Equipment' ? 'Artifact — Equipment' : preset === 'Human' ? 'Creature — Human · 2/2'
            : preset.includes('Creature') ? preset + ' · 2/2' : label === 'Adventure' ? preset + ' — Adventure' : preset}</small>
        </fieldset>;
      })}
      {error && <p role="alert">{error}</p>}
      <div className="close-options">
        <button type="button" disabled={pending} onClick={() => details ? setDetails(false) : close()}>{details ? 'Back' : 'Cancel'}</button>
        <button type="submit" disabled={pending}>{details ? 'Create draft' : 'Next'} <ArrowRight size={14} /></button>
      </div>
    </form>
  </EditorDialog>;
}
