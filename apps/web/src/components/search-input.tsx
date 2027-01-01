'use client';

import { useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { FilterQueryHandler, getFilterDefinition } from '@kindred-paths/shared';
import { useSearchShortcut } from './use-search-shortcut';

const parser = new FilterQueryHandler();

// Preserve every character and its position, including quotes, case and runs of spaces.
function highlight(value: string) {
  let offset = 0;
  return parser.tokenize(value).map(token => {
    const start = offset;
    while (/[ \t\u00a0]/.test(value[offset] ?? '')) offset += 1;
    const spaces = value.slice(start, offset);
    const length = token.type === 'term' ? token.value.length : token.type.endsWith('PAREN') ? 1 : token.type.length;
    const raw = value.slice(offset, offset + length);
    offset += length;
    const match = token.type === 'term' && /^([^!:=\s]+)(!?[:=])(.*)$/.exec(raw);
    if (!match) {
      const color = token.type === 'term' ? '' : token.type.endsWith('PAREN') ? 'group-' + (token.depth % 3) : 'operator';
      return <span key={start} className={color}>{spaces}{raw}</span>;
    }
    const [, key, operator, argument] = match;
    const definition = getFilterDefinition(key.toLowerCase());
    const rule = definition?.validation;
    const needle = argument.toLowerCase().replace(/^(["'])(.*)\1$/, '$2');
    const invalid = rule instanceof RegExp ? !rule.test(needle) : rule && !rule.includes(needle);
    return <span key={start}>{spaces}
      <span className={!definition || !needle ? 'invalid' : 'filter-key'}>{key}</span>
      <span className="operator">{operator}</span>
      <span className={invalid ? 'invalid' : 'filter-value'}>{argument}</span>
    </span>;
  });
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  onComposing?: (active: boolean, value: string) => void;
};

export function SearchInput({ value, onChange, onSubmit, onComposing }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLSpanElement>(null);
  const initial = useRef({ value, onChange });
  useLayoutEffect(() => {
    // A user can type into server-rendered HTML before React attaches the handlers.
    const element = input.current;
    if (element && element.value !== initial.current.value) initial.current.onChange(element.value);
    element?.classList.add('highlighting');
  }, []);
  useSearchShortcut(input);
  const syncScroll = () => {
    if (mirror.current && input.current) mirror.current.scrollLeft = input.current.scrollLeft;
  };
  useLayoutEffect(syncScroll, [value]);

  return <>
    <form className="query-field" role="search" onSubmit={event => {
      event.preventDefault();
      if (window.matchMedia('(pointer: coarse), (max-width: 760px)').matches) input.current?.blur();
      onSubmit?.();
    }}>
      <span ref={mirror} aria-hidden="true" className="query-colors">{highlight(value)}{value.match(/[ \t\u00a0]+$/)?.[0]}</span>
      <input type="search" enterKeyHint="search" ref={input} aria-label="Search cards" placeholder="Search cards"
        title="Try set:kmr is:art · ⌘/Ctrl + F" value={value} spellCheck={false} autoComplete="off" autoCapitalize="off"
        onScroll={syncScroll} onChange={event => onChange(event.target.value)}
        onCompositionStart={event => onComposing?.(true, event.currentTarget.value)}
        onCompositionEnd={event => onComposing?.(false, event.currentTarget.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault();
        }} />
    </form>
    {value && <button type="button" className="query-clear" aria-label="Clear search"
      onClick={() => { onChange(''); input.current?.focus(); }}><X size={15} /></button>}
  </>;
}
