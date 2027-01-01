'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Plus, Search, Upload, EyeOff } from 'lucide-react';
import { symbolRarities, type SymbolProposal, type SymbolRarity } from '@kindred-paths/shared';
import { EditorDialog } from '@/components/editor/dialog';
import { appFetch } from '@/lib/app-fetch';
import './symbols.css';

type Slot = { code: string; rarity: SymbolRarity; version: string; image?: string; source: string; hasOriginal: boolean };
type Entry = { code: string; custom: SymbolRarity[]; bundled: SymbolRarity[] };
const endpoint = '/api/editor/symbols';
const label = (name: string) => name[0].toUpperCase() + name.slice(1);
const pageSize = 10;
const valid = (code: string) => /^[A-Z0-9]{3}$/.test(code);

async function request<T>(params: string, body?: unknown): Promise<T> {
  const result = await appFetch(endpoint + params, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : {});
  const data = await result.json();
  if (!result.ok) throw new Error(data.error ?? 'Could not load symbols.');
  return data;
}

function SymbolImage({ image, alt }: { image?: string; alt: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return image ? <img src={image} alt={alt} /> : <span aria-label={alt}>—</span>;
}

function EditSymbol({ slot, counts, entries, close, saved, initialCode }: {
  initialCode: string;
  slot?: Slot; counts: Record<string, number>; entries: Entry[]; close: () => void; saved: (item: Slot) => void;
}) {
  const [code, setCode] = useState(slot && valid(slot.code) ? slot.code : initialCode);
  const [rarity, setRarity] = useState<SymbolRarity>(slot?.rarity ?? 'common');
  const [current, setCurrent] = useState(slot && valid(slot.code) ? slot : undefined);
  const [mode, setMode] = useState(slot && !valid(slot.code) ? 'copy' : 'upload');
  const [fromCode, setFrom] = useState(slot?.code ?? '');
  const [fromRarity, setFromRarity] = useState(rarity);
  const [bundled, setBundled] = useState(false);
  const [proposal, setProposal] = useState<SymbolProposal>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [original, setOriginal] = useState<string>();
  const count = counts[code + '-' + rarity] ?? 0;
  useEffect(() => {
    let active = true;
    setProposal(undefined); setCurrent(undefined); setError(''); setOriginal(undefined);
    if (!valid(code)) return;
    const url = '?code=' + code + '&rarity=' + rarity;
    request<Slot>(url).then(async item => {
      if (!active) return;
      setCurrent(item);
      if (item.hasOriginal && item.source !== 'bundled') {
        const base = await request<Slot>(url + '&bundled=true');
        if (active) setOriginal(base.image);
      }
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [code, rarity]);
  const run = async (operation: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await operation(); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const propose = async (action: string, image?: string) => {
    setProposal(undefined);
    setProposal(await request<SymbolProposal>('', {
      code, rarity, version: current?.version, preview: true, action, image, fromCode, fromRarity, fromBundled: bundled,
    }));
  };
  const upload = (file: File) => run(async () => {
    setProposal(undefined);
    if (file.size > 145000) throw new Error('Choose a file under 145 KB.');
    if (file.name.toLowerCase().endsWith('.svg')) await propose('set', await file.text());
    else {
      const reader = new FileReader();
      const image = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Cannot open this file.'));
        reader.readAsDataURL(file);
      });
      await propose('set', image);
    }
  });
  const changed = current && ['custom', 'hidden'].includes(current.source);
  const reset = () => { setProposal(undefined); setError(''); };
  return <EditorDialog title={slot && valid(slot.code) ? 'Edit set symbol' : 'Add set symbol'} onClose={close}>
    <fieldset className="symbol-edit" disabled={busy}>
      <div className="symbol-fields">
        <label>Set code<input aria-label="Set code" value={code} placeholder="KMR" maxLength={3}
          onChange={e => setCode(e.target.value.toUpperCase())} /></label>
        <label>Rarity<select value={rarity} onChange={e => setRarity(e.target.value as SymbolRarity)}>
          {symbolRarities.map(r => <option value={r} key={r}>{label(r)}</option>)}
        </select></label>
      </div>
      {current && <>
        <div className="symbol-compare">
          <div><SymbolImage image={current.image} alt="Current symbol" />Current · {current.source}</div>
          <ChevronRight size={17} />
          <div><SymbolImage image={proposal?.action === 'remove' ? original : proposal?.image} alt="Proposed symbol" />
            {proposal?.action === 'hide' ? 'Hidden' : proposal?.action === 'remove' ? original ? 'Bundled' : 'No symbol' : 'Preview'}</div>
        </div>
        <div className="symbol-tabs">
          {['upload', 'copy'].map(item => <button key={item} aria-pressed={mode === item}
            onClick={() => { setMode(item); reset(); }}>{item === 'copy' ? 'Copy from set' : 'Upload'}</button>)}
        </div>
        {mode === 'upload' ? <label className="symbol-upload">
          <Upload size={15} />Choose SVG or PNG <small>Up to 145 KB</small>
          <input type="file" accept=".svg,.png" onChange={e => {
            const file = e.target.files?.[0]; if (file) void upload(file); e.target.value = '';
          }} />
        </label> : <>
          <div className="symbol-fields">
            <label>From set<input list="symbol-codes" value={fromCode} maxLength={12}
              onChange={e => { setFrom(e.target.value.toUpperCase()); reset(); }} /></label>
            <datalist id="symbol-codes">{entries.map(s => <option value={s.code} key={s.code} />)}</datalist>
            <label>From rarity<select value={fromRarity} onChange={e => { setFromRarity(e.target.value as SymbolRarity); reset(); }}>
              {symbolRarities.map(r => <option value={r} key={r}>{label(r)}</option>)}
            </select></label>
          </div>
          <div className="symbol-actions">
            <label><input type="checkbox" checked={bundled} onChange={e => { setBundled(e.target.checked); reset(); }} /> Use original</label>
            <button disabled={!fromCode} onClick={() => run(() => propose('copy'))}>Preview copy</button>
          </div>
        </>}
        <div className="symbol-actions">
          {changed && <button onClick={() => run(() => propose('remove'))}>
            {current.hasOriginal ? 'Restore bundled' : 'Remove custom'}</button>}
          {current.hasOriginal && current.source !== 'hidden' &&
            <button onClick={() => run(() => propose('hide'))}>Hide symbol</button>}
        </div>
        <p>Applies to {count} {label(rarity).toLowerCase()} {code} {count === 1 ? 'card' : 'cards'}, including any public cards.</p>
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="symbol-footer">
        <button onClick={close}>Cancel</button>
        <button className="symbol-primary" disabled={!proposal || busy}
          onClick={() => run(async () => saved(await request<Slot>('', proposal)))}>
          {busy ? 'Working…' : proposal?.action === 'remove' ? 'Remove override' : proposal?.action === 'hide' ? 'Save blank' : 'Save symbol'}
        </button>
      </div>
    </fieldset>
  </EditorDialog>;
}

export function SymbolLibrary({ counts }: { counts: Record<string, number> }) {
  const router = useRouter();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [edit, setEdit] = useState<Slot | 'new'>();
  const [status, setStatus] = useState('Loading symbols…');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    request<{ sets: Entry[] }>('').then(data => {
      if (active) { setEntries(data.sets); if (!revision) setStatus(''); }
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [revision]);
  const search = query.toUpperCase().trim();
  const matches = entries.filter(entry => entry.code.includes(search));
  const rows = matches.slice(page * pageSize, (page + 1) * pageSize);
  const codes = rows.map(row => row.code).join(',');
  useEffect(() => {
    let active = true;
    setSlots([]);
    if (!codes) return;
    const timer = setTimeout(() => {
      request<Slot[]>('?codes=' + codes).then(result => { if (active) setSlots(result); })
        .catch(e => { if (active) setError(e.message); });
    }, 100);
    return () => { active = false; clearTimeout(timer); };
  }, [codes, revision]);
  return <main><section className="symbol-library">
    <Link href="/sets"><ChevronLeft size={15} />Sets</Link>
    <div className="symbol-heading"><h1>Set symbols</h1>
      <button className="symbol-primary" onClick={() => setEdit('new')}><Plus size={16} />Add symbol</button>
    </div>
    <div className="symbol-search">
      <Search size={16} /><input type="search" aria-label="Find a set code" placeholder="Find a set code" value={query}
        onChange={e => { setQuery(e.target.value); setPage(0); setStatus(''); }} />
      <span>{matches.length} sets</span>
    </div>
    {status && <p role="status">{status}</p>}{error && <p role="alert">{error}</p>}
    <div className="symbol-table">
      <div className="symbol-row symbol-labels"><span>Set</span>{symbolRarities.map(r => <span key={r}>{label(r)}</span>)}</div>
      {rows.map(({ code, custom }) => <div key={code} className="symbol-row">
        <div><strong>{code}</strong><small>{custom.length ? 'Custom' : code.length !== 3 ? 'Copy only' : 'Bundled'}</small></div>
        {symbolRarities.map(rarity => {
          const slot = slots.find(s => s.code === code && s.rarity === rarity);
          const title = code + ' · ' + label(rarity) + ' · ' + (slot?.source ?? 'loading');
          return <button key={rarity} aria-label={title} title={title} disabled={!slot}
            onClick={() => setEdit(slot)} data-custom={custom.includes(rarity)}>
            {slot?.source === 'hidden' ? <EyeOff size={16} /> : slot?.image ?
              <SymbolImage image={slot.image} alt="" /> : slot ? <Plus size={15} /> : <span>…</span>}
          </button>;
        })}
      </div>)}
    </div>
    {!matches.length && !status && <p>No symbols found. Add one for this set code.</p>}
    {matches.length > pageSize && <div className="symbol-pager">
      <button disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft size={16} />Previous</button>
      <span>{page + 1} / {Math.ceil(matches.length / pageSize)}</span>
      <button disabled={(page + 1) * pageSize >= matches.length} onClick={() => setPage(page + 1)}>Next<ChevronRight size={16} /></button>
    </div>}
    {edit && <EditSymbol initialCode={valid(search) ? search : ''} slot={edit === 'new' ? undefined : edit} counts={counts} entries={entries} close={() => setEdit(undefined)}
      saved={item => {
        setEdit(undefined); setPage(0); setQuery(item.code); setRevision(value => value + 1);
        setStatus(item.code + ' · ' + label(item.rarity) + ' updated'); router.refresh();
      }} />}
  </section></main>;
}
