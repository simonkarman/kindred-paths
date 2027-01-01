import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Search, X, RotateCw } from 'lucide-react';
import { cardHref, Layout, filterCardsBasedOnSearchWithFaces } from '@kindred-paths/shared';
import { SearchInput } from '../../apps/web/src/components/search-input';
import { useGalleryImage } from '../../apps/web/src/components/use-gallery-image';
import { CardSkeleton } from '../../apps/web/src/components/card-skeleton';
import { Logo } from '../../apps/web/src/components/logo';

const { cards, thumbs } = JSON.parse(document.getElementById('catalog').textContent);

// Only published cards reach this catalog. Private metadata stays on the server.
const searchable = cards.map(card => ({ ...card, tags: { ...card.tags, public: true } }));

function Picture({ card, side, large = false }) {
  const src = '/api/render/' + card.cid + '/' + side + '?variant=' + (large ? 'preview' : 'thumb');
  const { ref, status, attempt, url } = useGalleryImage(src, !large && !side ? thumbs[card.cid] : undefined);
  return <span className={status}>
    {status === 'loading' && <CardSkeleton card={card} side={side} />}
    {status === 'failed' ? <span>Image unavailable · {card.faces[side].name}</span> :
      <img key={attempt} ref={ref} alt={card.faces[side].name}
        loading={large || url.startsWith('data:') ? 'eager' : 'lazy'} src={url} />}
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
  const currentLink = () => {
    const cid = location.pathname.split('/')[2];
    const card = cards.find(c => c.cid === cid);
    const back = card && new Layout(card.layout).isDualRenderLayout() && new URLSearchParams(location.search).get('face') === '1';
    return { cid, side: back ? 1 : 0 };
  };
  const [selected, select] = useState(currentLink);
  useEffect(() => {
    const sync = () => {
      select(currentLink());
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
          const href = cardHref(card.cid, card.faces[0].name, side);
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
