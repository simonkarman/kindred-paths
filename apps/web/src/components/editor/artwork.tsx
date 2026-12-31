import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { Images, SlidersHorizontal } from 'lucide-react';
import type { DraftCommand, SerializedCard } from '@kindred-paths/shared';
import {
  artControls,
  placementTag,
  readPlacement,
  type ArtPlacement,
} from '@kindred-paths/renderer/cardconjurer/renderable';
import { EditorDialog } from './dialog';

function ArtBrowser({
  current,
  select,
  close,
}: {
  current?: string;
  select: (path: string) => void;
  close: () => void;
}) {
  const [files, setFiles] = useState<string[]>(),
    [failed, setFailed] = useState(false);
  const [query, search] = useState(''),
    [limit, setLimit] = useState(24);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/editor/art', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(setFiles)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const results = files?.filter((path) => terms.every((term) => path.toLowerCase().includes(term)));
  return createPortal(
    <EditorDialog title="Collection artwork" wide initialFocus="search" onClose={close}>
      <div className="art-search">
        <input
          type="search"
          aria-label="Search artwork"
          placeholder="Search filenames and folders…"
          data-dialog-field="search"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            setLimit(24);
          }}
        />
        <span role="status">
          {failed ? 'Could not load artwork' : results ? results.length + ' images' : 'Loading…'}
        </span>
      </div>
      {!files?.length && files && <p>Add PNG or JPEG files to your collection’s art folder.</p>}
      {!!files?.length && !results?.length && <p>No matches. Try a shorter name.</p>}
      <div className="art-grid" key={query}>
        {results?.slice(0, limit).map((path) => (
          <button key={path} aria-pressed={path === current} title={path} onClick={() => select(path)}>
            <Image
              unoptimized
              width={360}
              height={260}
              alt=""
              src={'/api/editor/art?file=' + encodeURIComponent(path)}
            />
            <span>{path}</span>
          </button>
        ))}
        {results && results.length > limit && (
          <button className="quiet-button" onClick={() => setLimit((n) => n + 24)}>
            Show more
          </button>
        )}
      </div>
    </EditorDialog>,
    document.body,
  );
}

const fields = Object.keys(artControls) as (keyof ArtPlacement)[];
export function Artwork({
  face,
  card,
  change,
}: {
  face: number;
  card: SerializedCard;
  change: (command: DraftCommand) => void;
}) {
  const [browse, setBrowse] = useState(false);
  const art = card.faces[face].art;
  const placement = readPlacement(card.tags, face);
  const adjusted = fields.some((field) => placement[field] !== artControls[field].initial);
  const resetTags = () => {
    const tags = { ...card.tags };
    for (const field of fields) delete tags[placementTag(face, field)];
    return tags;
  };
  const setArt = (value: string) => {
    setBrowse(false);
    if (value === art) return;
    const patch = { property: 'art' as const, face, value: value || undefined };
    if (adjusted) change({ type: 'patch', patches: [patch, { property: 'tags', value: resetTags() }] });
    else change({ type: 'set', patch, coalesce: face + ':art' });
  };
  return (
    <div className="artwork-field">
      <div className="art-reference">
        <label>
          Artwork reference
          <input
            aria-label="Artwork reference"
            placeholder="filename.png"
            value={art ?? ''}
            onChange={(e) => setArt(e.target.value)}
          />
        </label>
        <button className="quiet-button" aria-label="Browse artwork" onClick={() => setBrowse(true)}>
          <Images size={15} />
          Browse
        </button>
      </div>
      {art && (
        <details className="art-placement">
          <summary>
            <SlidersHorizontal size={14} /> Adjust framing {adjusted && <span>· Custom</span>}
          </summary>
          {fields.map((field) => {
            const { label, min, max, initial } = artControls[field];
            return (
              <label key={field}>
                {label}
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={1}
                  aria-label={'Art ' + label.toLowerCase()}
                  value={placement[field]}
                  onChange={(e) => {
                    const value = Number(e.target.value);
                    const tags = { ...card.tags };
                    const key = placementTag(face, field);
                    if (value === initial) delete tags[key];
                    else tags[key] = value;
                    change({ type: 'set', patch: { property: 'tags', value: tags }, coalesce: key });
                  }}
                />
                <output>
                  {placement[field]}
                  {field === 'rotate' ? '°' : '%'}
                </output>
              </label>
            );
          })}
          <button
            className="quiet-button"
            disabled={!adjusted}
            onClick={() => change({ type: 'set', patch: { property: 'tags', value: resetTags() } })}
          >
            Reset framing
          </button>
        </details>
      )}
      {browse && <ArtBrowser current={art} select={setArt} close={() => setBrowse(false)} />}
    </div>
  );
}
