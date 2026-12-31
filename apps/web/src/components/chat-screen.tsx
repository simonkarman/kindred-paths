'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { Maximize2, Minimize2, X } from 'lucide-react';

export function ExpandChat({ label, open }: { label: string; open: () => void }) {
  return <button className="expand-chat" title="Full screen" aria-label={label} onClick={open}>
    <Maximize2 size={15} />
  </button>;
}

/** Native modal keeps keyboard focus, nested dialogs and Escape in the expanded conversation. */
export function ChatScreen({ title, children, close, collection }: {
  collection?: boolean;
  title: string; children: ReactNode; close: () => void;
}) {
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
      <strong>{title}</strong>
      {collection ? <button onClick={close} aria-label="Close chat" title="Close chat · Esc"><X size={17} /> Close</button>
        : <button onClick={close} aria-label="Exit full screen" title="Exit full screen · Esc"><Minimize2 size={16} /> Esc</button>}
    </header>
    {children}
  </dialog>;
}

export function NextMessage() {
  return <div className="next-message" role="status">You can type and choose the next model. Send when this reply finishes.</div>;
}
