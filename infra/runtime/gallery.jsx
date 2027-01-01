import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Search, X, RotateCw } from 'lucide-react';
import { Layout, filterCardsBasedOnSearchWithFaces } from '@kindred-paths/shared';
import { SearchInput } from '../../apps/web/src/components/search-input';
import { Logo } from '../../apps/web/src/components/logo';

const { cards, thumbs } = JSON.parse(document.getElementById('catalog').textContent);

// Only published cards reach this catalog. Private metadata stays on the server.
const searchable = cards.map(card => ({ ...card, tags: { ...card.tags, public: true } }));

function Picture({ card, side, large = false }) {
  const [status, set] = useState('loading');
  const [attempt, retry] = useState(0);
  const inline = !large && !side && !attempt && thumbs[card.cid];
  const src = inline || '/api/render/' + card.cid + '/' + side + '?variant=' + (large ? 'preview' : 'thumb');
  useEffect(() => {
    if (status !== 'retrying') return;
    const id = setTimeout(() => { set('loading'); retry(n => n + 1); }, 600 * (attempt + 1));
    return () => clearTimeout(id);
  }, [status, attempt]);
  return <span className={status === 'retrying' ? 'loading' : status}>
    {status === 'failed' ? <span>Image unavailable · {card.faces[side].name}</span> :
      <img key={attempt} onLoad={() => set('ready')} onError={() => set(attempt < 2 ? 'retrying' : 'failed')}
        alt={card.faces[side].name} loading={large || inline ? 'eager' : 'lazy'} src={src} />}
  </span>;
}

function Inspect({ card, start, close }) {
  const modal = useRef(null);
  const [side, change] = useState(start);
  useEffect(() => { modal.current.showModal(); }, []);
  return <dialog ref={modal} onCancel={close} aria-label={card.faces[side].name}
    onClick={event => { if (event.target === modal.current) close(); }}>
    <Picture key={side} card={card} side={side} large />
    <footer>
      {new Layout(card.layout).isDualRenderLayout() &&
        <button onClick={() => change(1 - side)}><RotateCw size={17}/> Flip</button>}
      <button onClick={close}><X size={17}/> Close</button>
    </footer>
  </dialog>;
}

function Gallery() {
  const [search, filter] = useState(new URLSearchParams(location.search).get('q') ?? '');
  const [selected, select] = useState({ cid: location.pathname.split('/')[2], side: 0 });
  useEffect(() => {
    const sync = () => {
      select({ cid: location.pathname.split('/')[2], side: history.state?.side ?? 0 });
      filter(new URLSearchParams(location.search).get('q') ?? '');
    };
    addEventListener('popstate', sync);
    return () => removeEventListener('popstate', sync);
  }, []);
  const current = cards.find(card => card.cid === selected.cid);
  const results = filterCardsBasedOnSearchWithFaces(searchable, search);
  const address = value => value ? '/?q=' + encodeURIComponent(value) : '/';
  function close() {
    if (history.state?.fromGrid) return history.back();
    history.replaceState(null, '', address(search));
    select({});
  }
  return <>
    <header>
      <a href={address(search)} className="brand"><Logo/><span>Kindred Paths</span></a>
      <div className="guest-search"><Search size={17}/><SearchInput value={search} onChange={value => {
        filter(value);
        history.replaceState(null, '', address(value));
      }} /></div>
      <a href="/auth/login">Sign in</a>
    </header>
    <main>
      {!results.length ? <p>No cards found.</p> :
        results.map(({ card, matchingFaceIndices }) => {
          const side = new Layout(card.layout).isDualRenderLayout() ? matchingFaceIndices[0] ?? 0 : 0;
          const href = '/card/' + card.cid;
          return <a href={href} key={card.cid} onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            history.pushState({ fromGrid: true, side }, '', href);
            select({ cid: card.cid, side });
          }}><Picture key={side} card={card} side={side}/></a>;
        })}
    </main>
    {current && <Inspect card={current} start={selected.side} close={close} />}
  </>;
}

createRoot(document.getElementById('gallery')).render(<Gallery/>);
