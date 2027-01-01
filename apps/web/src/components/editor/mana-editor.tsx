'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Keyboard, Undo2 } from 'lucide-react';
import {
  cardColors, formatManaCost, hybridManaTypes, manaSymbolText, orderedManaSymbols, parseManaCost,
  type FieldPatch, type Mana, type ManaCost, type SerializedCardFace,
} from '@kindred-paths/shared';
import { ManaSymbol } from '../mana-cost';
import { EditorDialog } from './dialog';
import './mana-editor.css';

export function CostValue({ face }: { face: SerializedCardFace }) {
  if (!face.manaCost) return <span className="muted">No mana cost</span>;
  return <span className="inline-flex items-center gap-1 flex-wrap">
    {orderedManaSymbols(face.manaCost).map(({ symbol }, i) => <ManaSymbol key={i} symbol={symbol} />)}
  </span>;
}

export function ManaEditor({ face, set, onUndo, onClose }: {
  face: SerializedCardFace;
  set: (patch: FieldPatch) => void;
  onUndo: () => void;
  onClose: () => void;
}) {
  const [steps, setSteps] = useState(0);
  const [text, setText] = useState<string>();
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const typing = text !== undefined;
  const parsed = typing ? parseManaCost(text) : null;
  const cost = parsed?.ok ? parsed.cost : face.manaCost;
  const notation = formatManaCost(cost).toUpperCase();
  const problem = error || (parsed && !parsed.ok ? parsed.error : '');

  useEffect(() => {
    if (typing) {
      input.current?.focus();
      input.current?.select();
    }
  }, [typing]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  function resetInput() {
    setText(undefined);
    setError('');
    setCopied(false);
  }

  function apply(next: ManaCost) {
    resetInput();
    if (formatManaCost(next) === formatManaCost(face.manaCost)) return;
    set({ property: 'manaCost', value: next });
    setSteps(n => Math.min(n + 1, 100));
  }

  function adjust(key: Mana, delta: number) {
    const next = { ...cost };
    const count = (next[key] ?? 0) + delta;
    if (count > 0) next[key] = count;
    else delete next[key];
    apply(Object.values(next).some(Boolean) ? next : undefined);
  }

  function paste(event: React.ClipboardEvent) {
    event.preventDefault();
    const raw = event.clipboardData.getData('text/plain').trim();
    if (!raw || raw.length > 512) {
      setError('Paste a single mana cost like 2WU or {2}{W/U}.');
      return;
    }
    const result = parseManaCost(raw);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    apply(result.cost);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(notation);
      setCopied(true);
    } catch {
      setText(notation);
      input.current?.select();
      setError('Select the mana cost and copy it manually.');
    }
  }

  function palette(keys: readonly Mana[], label: string, hybrid = false) {
    return <div className={hybrid ? 'mana-tray mana-hybrids' : 'mana-tray'} role="group" aria-label={label}>
      {keys.map(key => <button key={key} type="button" aria-label={'Add ' + key} onClick={() => adjust(key, 1)}>
        <ManaSymbol symbol={manaSymbolText(key)} size="lg" />
      </button>)}
    </div>;
  }

  return (
    <EditorDialog title="Mana cost" onClose={onClose} onPaste={paste}
      actions={<button className="mana-undo" disabled={!steps || typing}
        onClick={() => { resetInput(); onUndo(); setSteps(n => n - 1); }}>
        <Undo2 size={14} /> Undo
      </button>}>
      <div className="mana-editor">
        <div className="mana-preview">
          <span className="mana-name">{face.name || 'Untitled card'}</span>
          <div className="mana-current" aria-live="polite">
            {!cost && <span>No mana cost</span>}
            {orderedManaSymbols(cost).map(({ key, symbol }, i) => typing
              ? <ManaSymbol key={i} symbol={symbol} size="lg" />
              : <button type="button" key={i} aria-label={'Remove ' + (symbol === '0' ? 'zero cost' : key)}
                onClick={() => adjust(key, -1)}>
                <ManaSymbol symbol={symbol} size="lg" />
              </button>)}
            {cost && <button className="mana-copy" type="button" aria-label={copied ? 'Copied' : 'Copy mana cost'}
              title={copied ? 'Copied' : 'Copy ' + notation} onClick={() => void copy()}>
              {copied ? <Check size={16} /> : <Copy size={15} />}
            </button>}
          </div>
        </div>
        {typing ? (
          <form onSubmit={event => {
            event.preventDefault();
            if (parsed?.ok) apply(parsed.cost);
          }}>
            <label htmlFor="mana-text">Type or paste a mana cost</label>
            <div className="mana-entry">
              <input ref={input} id="mana-text" type="text" value={text} placeholder="2WU" maxLength={512}
                autoComplete="off" autoCorrect="off" spellCheck={false} aria-invalid={!parsed?.ok}
                onKeyDown={event => {
                  if (event.key === 'Escape') { event.preventDefault(); resetInput(); }
                }}
                onChange={event => { setText(event.target.value); setError(''); setCopied(false); }} />
              <button type="submit" className="mana-apply" disabled={!parsed?.ok}>Apply</button>
            </div>
            <p>Use W/U for hybrid, C for colorless and 0 for zero cost.</p>
          </form>
        ) : <>
          <p>Tap to add · tap the cost above to remove</p>
          <div className="mana-basic">
            {palette(['generic', 'x', 'colorless'], 'Generic, variable and colorless mana')}
            {palette(cardColors, 'Colored mana')}
          </div>
          <p>Hybrid</p>
          {palette(hybridManaTypes, 'Hybrid mana', true)}
        </>}
        {problem && <p role="alert">{problem}</p>}
        <div className="mana-footer">
          <button type="button" onClick={() => apply(undefined)}>No cost</button>
          <button type="button" onClick={() => apply({})}>Zero cost {'{0}'}</button>
          {typing ? <button type="button" onClick={resetInput}>Cancel</button> :
            <button type="button" onClick={() => { setError(''); setText(notation); }}>
              <Keyboard size={16} /> Type cost
            </button>}
        </div>
      </div>
    </EditorDialog>
  );
}
