'use client';
import { useState } from 'react';
import { Check } from 'lucide-react';
import { colorLabel } from './editor-commands';
import { ManaSymbol } from '../mana-cost';
import {
  cardColors, capitalize, manaSymbolText, type CardColor,
  editorTypes,
  subtypeSuggestions,
  type SerializedCardFace,
  type SerializedCard,
  type FieldPatch,
} from '@kindred-paths/shared';

export function ColorChoices({ colors, token, onChange }: {
  colors: CardColor[]; token?: boolean; onChange: (colors: CardColor[]) => void;
}) {
  const title = colorLabel(token);
  return (
    <div className="color-choices" role="group" aria-label={title}>
      <div className="color-label">{title}</div>
      {([...cardColors, 'colorless'] as const).map(color => {
        const selected = color === 'colorless' ? !colors.length : colors.includes(color);
        return (
          <button key={color} type="button" aria-pressed={selected} aria-label={capitalize(color)}
            onClick={() => {
              if (color === 'colorless') {
                if (colors.length) onChange([]);
              } else onChange(selected ? colors.filter(c => c !== color) : [...colors, color]);
            }}>
            <ManaSymbol symbol={manaSymbolText(color)} />
            {capitalize(color)}
            {selected && <Check size={14} aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

export function TypesEditor({
  card,
  face,
  set,
}: {
  card: SerializedCard;
  face: SerializedCardFace;
  set: (patch: FieldPatch) => void;
}) {
  const [multiple, setMultiple] = useState(face.types.length > 1),
    [subtype, setSubtype] = useState('');
  const subtypes = face.subtypes ?? [];
  const suggestions = subtypeSuggestions(face.types).filter(
    (s) => !subtypes.includes(s) && s.includes(subtype.toLowerCase()),
  );
  const add = (value = subtype) => {
    value = value.trim().toLowerCase();
    if (value && !subtypes.includes(value)) set({ property: 'subtypes', value: [...subtypes, value] });
    setSubtype('');
  };
  return (
    <>
      <div className="choice-row">
        <label>
          <input
            type="checkbox"
            checked={multiple}
            onChange={(e) => {
              setMultiple(e.target.checked);
              if (!e.target.checked && face.types.length > 1)
                set({ property: 'types', value: { types: [face.types.at(-1)], isToken: card.isToken } });
            }}
          />{' '}
          Multiple types
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!card.isToken}
            onChange={(e) =>
              set({
                property: 'types',
                value: { types: face.types, isToken: e.target.checked ? true : undefined },
              })
            }
          />{' '}
          Token
        </label>
      </div>
      <div className="type-grid">
        {editorTypes.map((type) => (
          <button
            key={type}
            data-dialog-field="types"
            className={`choice ${face.types.includes(type) ? 'selected' : ''}`}
            aria-pressed={face.types.includes(type)}
            onClick={() => {
              let next: SerializedCardFace['types'] = [type];
              if (multiple && !['instant', 'sorcery', 'planeswalker'].includes(type)) {
                const compatible = face.types.filter(
                  (t) => !['instant', 'sorcery', 'planeswalker'].includes(t),
                );
                const values = compatible.includes(type)
                  ? compatible.filter((t) => t !== type)
                  : [...compatible, type];
                if (!values.length) return;
                next = values as SerializedCardFace['types'];
              }
              set({ property: 'types', value: { types: next, isToken: card.isToken } });
            }}
          >
            {type}
          </button>
        ))}
      </div>
      <div className="choice-row">
        {['none', 'legendary', 'basic'].map((supertype) => (
          <button
            key={supertype}
            data-dialog-field="supertype"
            className={`choice ${(face.supertype ?? 'none') === supertype ? 'selected' : ''}`}
            disabled={
              face.types.includes('planeswalker') ||
              (supertype === 'basic' &&
                (card.layout !== 'normal' ||
                  card.isToken ||
                  face.types.length !== 1 ||
                  face.types[0] !== 'land'))
            }
            onClick={() =>
              set({ property: 'supertype', value: supertype === 'none' ? undefined : supertype })
            }
          >
            {supertype}
          </button>
        ))}
      </div>
      {!face.types.includes('planeswalker') && (
        <>
          <div className="subtype-list">
            {subtypes.map((s, i) => (
              <span key={s} className="subtype-chip">
                <span>{s}</span>
                <button
                  aria-label={`Move ${s} left`}
                  disabled={!i}
                  onClick={() => {
                    const next = [...subtypes];
                    [next[i - 1], next[i]] = [next[i], next[i - 1]];
                    set({ property: 'subtypes', value: next });
                  }}
                >
                  ‹
                </button>
                <button
                  aria-label={`Move ${s} right`}
                  disabled={i === subtypes.length - 1}
                  onClick={() => {
                    const next = [...subtypes];
                    [next[i], next[i + 1]] = [next[i + 1], next[i]];
                    set({ property: 'subtypes', value: next });
                  }}
                >
                  ›
                </button>
                <button
                  aria-label={`Remove ${s}`}
                  onClick={() => set({ property: 'subtypes', value: subtypes.filter((_, n) => n !== i) })}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <form
            className="subtype-add"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input
              data-dialog-field="subtypes"
              aria-label="Add subtype"
              placeholder="Add subtype…"
              value={subtype}
              onChange={(e) => setSubtype(e.target.value)}
              list="editor-subtype-suggestions"
            />
            <datalist id="editor-subtype-suggestions">
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <button className="small-button">Add</button>
          </form>
          <div className="choice-row">
            {suggestions.slice(0, 8).map((s) => (
              <button key={s} className="text-button" onClick={() => add(s)}>
                {s}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
const reservedTag = (name: string) => ['public', 'createdAt', 'deleted', 'balanced'].includes(name) || /^setting(?:-back)?$|^(?:fs|art)\//.test(name);
export function TagsEditor({
  tags = {},
  onChange,
}: {
  tags?: SerializedCard['tags'];
  onChange: (tags: SerializedCard['tags']) => void;
}) {
  const [key, setKey] = useState(''),
    [error, setError] = useState('');
  return (
    <div className="tags-editor">
      <label className="public-tag">
        <input type="checkbox" checked={tags.public === true} onChange={event => {
          const next = { ...tags };
          if (event.target.checked) next.public = true;
          else delete next.public;
          onChange(Object.keys(next).length ? next : undefined);
        }} />
        Show in public gallery
        <small>Anyone can view this card after you save.</small>
      </label>
      {Object.entries(tags)
        .filter(([name, v]) => name !== 'public' && v !== undefined)
        .map(([name, value]) => (
          reservedTag(name) ? (
            <div className="managed-tag" key={name} title="Managed by Kindred Paths">
              <span>{name}</span><span>{String(value)}</span><small>Read only</small>
            </div>
          ) : <div className="tag-row" key={name}>
            <input
              aria-label={`Tag name ${name}`}
              readOnly={reservedTag(name)}
              defaultValue={name}
              onBlur={(e) => {
                const next = e.target.value.trim();
                if (next === name) return;
                if (!next || Object.hasOwn(tags, next) || reservedTag(next)) {
                  e.target.value = name;
                  setError('Use a unique, nonempty tag name');
                  return;
                }
                const updated = { ...tags };
                delete updated[name];
                updated[next] = value;
                onChange(updated);
              }}
            />
            <select
              aria-label={`Type of ${name}`}
              disabled={reservedTag(name)}
              value={typeof value}
              onChange={(e) =>
                onChange({
                  ...tags,
                  [name]:
                    e.target.value === 'number'
                      ? 0
                      : e.target.value === 'boolean'
                        ? false
                        : String(value ?? ''),
                })
              }
            >
              <option>string</option>
              <option>number</option>
              <option>boolean</option>
            </select>
            {typeof value === 'boolean' ? (
              <select
                aria-label={`Value of ${name}`}
                disabled={reservedTag(name)}
                value={String(value)}
                onChange={(e) => onChange({ ...tags, [name]: e.target.value === 'true' })}
              >
                <option>true</option>
                <option>false</option>
              </select>
            ) : (
              <input
                aria-label={`Value of ${name}`}
                readOnly={reservedTag(name)}
                type={typeof value === 'number' ? 'number' : 'text'}
                value={value ?? ''}
                onChange={(e) =>
                  onChange({
                    ...tags,
                    [name]: typeof value === 'number' ? Number(e.target.value) : e.target.value,
                  })
                }
              />
            )}
            <button
              aria-label={`Remove tag ${name}`}
              disabled={reservedTag(name)}
              onClick={() => {
                const next = { ...tags };
                delete next[name];
                onChange(Object.keys(next).length ? next : undefined);
              }}
            >
              ×
            </button>
          </div>
        ))}
      <form
        className="subtype-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!key.trim() || Object.hasOwn(tags, key.trim()) || reservedTag(key.trim())) {
            setError('Use a unique tag name. Settings and rendering tags have dedicated controls.');
            return;
          }
          onChange({ ...tags, [key.trim()]: '' });
          setKey('');
          setError('');
        }}
      >
        <input
          aria-label="New tag name"
          placeholder="Add a tag…"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button className="small-button">Add</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
