'use client';
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChatListContext, RecentChats } from './workspace/chat-list';
import { Maximize2, Minimize2, PanelLeft, X } from 'lucide-react';

export function ExpandChat({ label, open }: { label: string; open: () => void }) {
  return <button className="expand-chat" title="Full screen" aria-label={label} onClick={open}>
    <Maximize2 size={15} />
  </button>;
}

/** Native modal keeps keyboard focus, nested dialogs and Escape in the expanded conversation. */
export function ChatScreen({ title, children, close, collection, active }: {
  active?: string;
  collection?: boolean;
  title: string; children: ReactNode; close: () => void;
}) {
  const workspace = useContext(ChatListContext);
  const [expanded, setExpanded] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 940);
  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 939px)');
    const collapse = () => { if (narrow.matches) setExpanded(false); };
    narrow.addEventListener('change', collapse);
    return () => narrow.removeEventListener('change', collapse);
  }, []);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector('textarea')?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="chat-screen" aria-label={title} onCancel={event => {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    close();
  }} onClick={event => {
    // A collection chat is part of the URL. Closing it here would replace the link's destination.
    if (!collection && (event.target as Element).closest('a[href^="/"]') && !event.metaKey && !event.ctrlKey) close();
  }}>
    <header>
      {workspace && <button aria-label="Toggle recent chats" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <PanelLeft size={17} />
      </button>}
      <strong>{title}</strong>
      {collection ? <button onClick={close} aria-label="Close chat" title="Close chat · Esc"><X size={17} /> Close</button>
        : <button onClick={close} aria-label="Exit full screen" title="Exit full screen · Esc"><Minimize2 size={16} /> Esc</button>}
    </header>
    <div className="chat-layout">
      {workspace && expanded && <RecentChats active={active} />}
      {children}
    </div>
  </dialog>;
}

export function NextMessage() {
  return <div className="next-message" role="status">You can type and choose the next model. Send when this reply finishes.</div>;
}
