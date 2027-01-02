'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { KeyRound, Layers, MessagesSquare, Shapes, LoaderCircle, LogOut, Search, Settings } from 'lucide-react';
import { SearchInput } from './search-input';
import { KeyManager } from './mcp-keys';
import { Logo } from './logo';
import { SocialLinks } from './social-links';

const DEBOUNCE_MS = 350;

export function SiteHeader({ demo, actions, onHome }: { demo?: string; actions?: React.ReactNode; onHome?: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().get('q') ?? '';
  const hosted = !demo && process.env.NEXT_PUBLIC_KP_HOSTED === '1';
  const [open, setOpen] = useState(false);
  const [keys, setKeys] = useState(false);
  const navigation = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (!navigation.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const [value, setValue] = useState(query);
  const [composing, setComposing] = useState(false);
  const [pending, setPending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const previous = useRef({ pathname, query });
  const submitted = useRef<string | null>(null);

  // A navigation can finish after more keystrokes. Acknowledge our own URL
  // without writing the trimmed or outdated query back into the native input.
  useEffect(() => {
    if (previous.current.pathname === pathname && previous.current.query === query) return;
    previous.current = { pathname, query };
    if (submitted.current === query && (pathname === '/' || pathname === '/search')) {
      submitted.current = null;
      return;
    }
    submitted.current = null;
    clearTimeout(timer.current);
    setPending(false);
    setValue(query);
  }, [pathname, query]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const navigate = (next: string) => {
    clearTimeout(timer.current);
    setPending(false);
    const trimmed = next.trim();
    const search = trimmed ? '?q=' + encodeURIComponent(trimmed) : '';
    if (window.location.pathname === '/' || window.location.pathname === '/search') {
      if ((new URLSearchParams(location.search).get('q') ?? '') === trimmed) return;
      submitted.current = trimmed;
      // The gallery already has the cards. Update useSearchParams locally.
      window.history.pushState(null, '', location.pathname + search);
    } else {
      submitted.current = trimmed;
      router.push('/search' + search);
    }
  };

  const onChange = (next: string, composingNow = composing) => {
    setValue(next);
    clearTimeout(timer.current);
    const changed = !composingNow && next.trim() !== (submitted.current ?? query);
    setPending(changed);
    if (changed) timer.current = setTimeout(() => navigate(next), DEBOUNCE_MS);
  };

  const home = value.trim() ? '/?q=' + encodeURIComponent(value.trim()) : '/';
  return (
    <header className="site-header">
      <Link href={home} prefetch={false} onNavigate={() => {
        clearTimeout(timer.current);
        setPending(false);
        onHome?.();
      }} className="brand" aria-label="Kindred Paths home">
        <Logo className="size-8" /><span>Kindred Paths</span>
      </Link>
      <div className="site-search">
        {pending ? <LoaderCircle className="animate-spin" size={16} /> : <Search size={16} />}
        <SearchInput value={value} onChange={onChange} onSubmit={() => navigate(value)}
          onComposing={(active, next) => { setComposing(active); onChange(next, active); }} />
      </div>
      <nav ref={navigation} className="header-nav" data-open={open} aria-label="Main">
        <button ref={toggle} type="button" className="header-toggle" data-account={hosted || !!actions}
          aria-expanded={open} aria-controls="header-links" title="Settings" aria-label="Settings"
          onClick={() => setOpen(!open)}><Settings size={19} /></button>
        <div className="header-links" id="header-links" onClick={event => {
          if ((event.target as Element).closest('a,button')) setOpen(false);
        }}>
          <Link href="/sets" aria-label="Sets" title="Sets"><Layers size={18} /><span>Sets</span></Link>
          {actions}
          {(actions || hosted) && <div className="header-account">
            <Link href="/chats"><MessagesSquare size={16} />Chats</Link>
            <Link href="/sets/symbols"><Shapes size={16} />Set symbols</Link>
            {hosted && <>
              <button className="mcp-open" onClick={() => { toggle.current?.focus(); setKeys(true); }}>
                <KeyRound size={16} /> MCP keys
              </button>
              <a href="/auth/logout"><LogOut size={16} /> Sign out</a>
            </>}
          </div>}
          {demo ? (
            <a href="/tour" target="_top" className="demo-link text-xs text-navy-700">{demo === 'sample' ? 'Demo · Samples' : 'Demo · Live AI'}</a>
          ) : hosted ? null : <SocialLinks className="hidden xl:flex" />}
        </div>
      </nav>
      {keys && <KeyManager close={() => setKeys(false)} />}
    </header>
  );
}
