import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Search, X, RotateCw } from 'lucide-react';
import { Layout, filterCardsBasedOnSearchWithFaces } from '@kindred-paths/shared';
import { Logo } from '../../apps/web/src/components/logo';

function Picture({ card, side, large = false }) {
  const [status, set] = useState('loading');
  return <span className={status}>
    {status === 'failed' ? <span>Image unavailable · {card.faces[side].name}</span> :
      <img onLoad={() => set('ready')} onError={() => set('failed')} alt={card.faces[side].name}
        loading={large ? 'eager' : 'lazy'} src={'/api/render/' + card.cid + '/' + side + (large ? '' : '?variant=thumb')} />}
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
  const [cards, set] = useState(), [error, fail] = useState(false);
  const [search, filter] = useState(new URLSearchParams(location.search).get('q') ?? '');
  const [selected, select] = useState({ cid: location.pathname.split('/')[2], side: 0 });
  useEffect(() => {
    fetch('/api/cards').then(response => {
      if (!response.ok) throw Error();
      return response.json();
    }).then(set).catch(() => fail(true));
    const sync = () => {
      select({ cid: location.pathname.split('/')[2], side: history.state?.side ?? 0 });
      filter(new URLSearchParams(location.search).get('q') ?? '');
    };
    addEventListener('popstate', sync);
    return () => removeEventListener('popstate', sync);
  }, []);
  const current = cards?.find(card => card.cid === selected.cid);
  const results = filterCardsBasedOnSearchWithFaces(cards ?? [], search);
  const address = value => value ? '/?q=' + encodeURIComponent(value) : '/';
  function close() {
    if (history.state?.fromGrid) return history.back();
    history.replaceState(null, '', address(search));
    select({});
  }
  return <>
    <header>
      <a href="/" className="brand"><Logo/><span>Kindred Paths</span></a>
      <label><Search size={17}/><input aria-label="Search cards" type="search" placeholder="Search cards"
        value={search} onChange={event => {
          filter(event.target.value);
          history.replaceState(null, '', address(event.target.value));
        }}/></label>
      <a href="/auth/login">Sign in</a>
    </header>
    <main>
      {error ? <p>Couldn’t load the cards. <a href="/">Retry</a></p> : !cards ?
        Array.from({ length: 7 }, (_, index) => <span className="loading" key={index} />) :
        !results.length ? <p>No cards found.</p> :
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
