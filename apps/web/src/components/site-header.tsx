'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Search } from 'lucide-react';
import { SearchInput } from './search-input';
import { McpKeys } from './mcp-keys';
import { Logo } from './logo';
import { SocialLinks } from './social-links';

const DEBOUNCE_MS = 350;

export function SiteHeader({ demo, actions, onHome }: { demo?: string; actions?: React.ReactNode; onHome?: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().get('q') ?? '';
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

  return (
    <header className="site-header">
      <Link href="/" onNavigate={onHome} className="brand" aria-label="Kindred Paths home">
        <Logo className="size-8" /><span>Kindred Paths</span>
      </Link>
      <div className="site-search">
        {pending ? <LoaderCircle className="animate-spin" size={16} /> : <Search size={16} />}
        <SearchInput value={value} onChange={onChange} onSubmit={() => navigate(value)}
          onComposing={(active, next) => { setComposing(active); onChange(next, active); }} />
      </div>
      <Link href="/sets">Sets</Link>
      {actions}
      {demo ? (
        <a href="/tour" target="_top" className="demo-link text-xs text-navy-700">{demo === 'sample' ? 'Demo · Samples' : 'Demo · Live AI'}</a>
      ) : process.env.NEXT_PUBLIC_KP_HOSTED === '1' ? (
        <><McpKeys /><a href="/auth/logout">Sign out</a></>
      ) : <SocialLinks className="hidden xl:flex" />}
    </header>
  );
}
