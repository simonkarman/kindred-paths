'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Search } from 'lucide-react';
import { useSearchShortcut } from './use-search-shortcut';
import { McpKeys } from './mcp-keys';
import { Logo } from './logo';
import { SocialLinks } from './social-links';

const DEBOUNCE_MS = 350;

export function SiteHeader({ demo, actions, onHome }: { demo?: string; actions?: React.ReactNode; onHome?: () => void }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inputRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(inputRef);

  const [value, setValue] = useState(searchParams.get('q') ?? '');
  const [pending, setPending] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Tracks the last committed (navigated-to) query, so we can tell whether a change is
  // "meaningful" (would actually alter the search) vs. incidental (e.g. the trailing space
  // the Cmd/Ctrl+F shortcut appends), which shouldn't spin up the spinner/debounce.
  const lastQueryRef = useRef(searchParams.get('q')?.trim() ?? '');

  // Keep the input in sync if the URL's query changes from elsewhere (e.g. back/forward nav).
  useEffect(() => {
    setValue(searchParams.get('q') ?? '');
    lastQueryRef.current = searchParams.get('q')?.trim() ?? '';
  }, [searchParams]);

  // A queued search must never navigate away from a newly opened card.
  useEffect(() => {
    setPending(false);
    return () => clearTimeout(debounceRef.current ?? undefined);
  }, [searchParams]);

  const navigate = (query: string) => {
    const trimmed = query.trim();
    lastQueryRef.current = trimmed;
    const search = trimmed ? `?q=${encodeURIComponent(trimmed)}` : '';
    router.push(`/search${search}`);
    setPending(false);
  };

  const onChange = (next: string) => {
    setValue(next);
    if (next.trim() === lastQueryRef.current) {
      // Only whitespace changed (e.g. the shortcut's trailing space) — nothing to search yet.
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setPending(false);
      return;
    }
    setPending(true);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => navigate(next), DEBOUNCE_MS);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      navigate(value);
    }
  };

  return (
    <header className="site-header">
      <Link href="/" onNavigate={onHome} className="brand" aria-label="Kindred Paths home">
        <Logo className="size-8" /><span>Kindred Paths</span>
      </Link>
      <div className="site-search">
        {pending ? <LoaderCircle className="animate-spin" size={16} /> : <Search size={16} />}
        <input ref={inputRef} type="search" aria-label="Search cards" value={value}
          onChange={e => onChange(e.target.value)} onKeyDown={onKeyDown}
          placeholder="Search cards" title="Try set:kmr is:art · ⌘/Ctrl + F" />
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
