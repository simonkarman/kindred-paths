import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { completions } from './text-codes';
import './rule-text-area.css';

type Props = {
  value: string;
  onChange: (value: string) => void;
  rows: number;
  placeholder: string;
  'aria-label': string;
};

function positionMenu(input: HTMLTextAreaElement, menu: HTMLElement) {
  const box = input.getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop ?? 0;
  const bottom = top + (viewport?.height ?? window.innerHeight);
  const above = box.top - top > bottom - box.bottom;
  const room = above ? box.top - top : bottom - box.bottom;
  menu.style.maxHeight = Math.min(230, Math.max(0, room - 14)) + 'px';
  menu.style.left = Math.max(8, Math.min(box.left, window.innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = (above ? box.top - menu.offsetHeight - 5 : box.bottom + 5) + 'px';
  menu.hidden = box.bottom < top || box.top > bottom;
}

export function RuleTextArea({ value, onChange, ...props }: Props) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const caret = useRef<number | null>(null);
  const [token, setToken] = useState<{ start: number; end: number } | null>(null);
  const [active, setActive] = useState(0);
  const options = token && value[token.start] === '{' ? completions(value.slice(token.start + 1, token.end)) : [];
  const open = options.length > 0;
  const update = (input: HTMLTextAreaElement) => {
    const { selectionStart: end, selectionEnd } = input;
    const match = /\{[^\s{}]*$/.exec(input.value.slice(0, end));
    setToken(end === selectionEnd && match ? { start: match.index, end } : null);
    setActive(0);
  };
  const choose = (code: string) => {
    if (!token || !field.current) return;
    const { start } = token;
    const suffix = value.slice(field.current.selectionStart).replace(/^[^\s{}]*\}/, '');
    caret.current = start + code.length;
    setToken(null);
    onChange(value.slice(0, start) + code + suffix);
  };

  useLayoutEffect(() => {
    if (caret.current === null) return;
    field.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (field.current && menu.current) positionMenu(field.current, menu.current);
    };
    place();
    const viewport = window.visualViewport;
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    viewport?.addEventListener('resize', place);
    viewport?.addEventListener('scroll', place);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      viewport?.removeEventListener('resize', place);
      viewport?.removeEventListener('scroll', place);
    };
  }, [open, value]);
  useLayoutEffect(() => {
    const list = menu.current;
    const row = list?.children[active] as HTMLElement | undefined;
    if (!list || !row) return;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
  }, [active, open, value]);

  return <>
    <textarea {...props} ref={field} value={value}
      aria-autocomplete="list" aria-controls={open ? id : undefined}
      aria-activedescendant={open ? id + '-' + active : undefined}
      onChange={event => {
        onChange(event.currentTarget.value);
        update(event.currentTarget);
      }}
      onClick={event => update(event.currentTarget)}
      onBlur={() => setToken(null)}
      onKeyDown={event => {
        if (!open || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
        const key = event.key;
        if (key === 'Escape') setToken(null);
        else if (key === 'ArrowDown' || key === 'ArrowUp')
          setActive((active + (key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
        else if ((key === 'Enter' || key === 'Tab') && !event.shiftKey) choose(options[active][0]);
        else {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab', 'Enter'].includes(key)) setToken(null);
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      }} />
    {open && createPortal(
      <div id={id} role="listbox" aria-label="Text codes" ref={menu} className="rule-completions"
        onMouseDown={event => event.preventDefault()}>
        {options.map(([code, label], index) => (
          <div role="option" aria-selected={index === active} id={id + '-' + index} key={code}
            onClick={() => choose(code)}>
            <code>{code}</code><span>{label}</span>
          </div>
        ))}
      </div>, document.body)}
  </>;
}
