'use client';
import { useEffect, useRef } from 'react';
export function EditorDialog({
  title,
  children,
  onClose,
  wide = false,
  initialFocus,
  actions,
  onPaste,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
  initialFocus?: string;
  actions?: React.ReactNode;
  onPaste?: React.ClipboardEventHandler<HTMLDialogElement>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const trigger = document.activeElement as HTMLElement;
    ref.current?.showModal();
    if (initialFocus)
      ref.current
        ?.querySelector<HTMLElement>(`[data-dialog-field="${initialFocus}"]:not(:disabled)`)
        ?.focus();
    return () => {
      ref.current?.close();
      trigger?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`editor-dialog ${wide ? 'wide' : ''}`}
      aria-label={title}
      onPaste={onPaste}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-heading">
        <strong>{title}</strong>
        {actions}
        <button className="quiet-button" aria-label={`Close ${title}`} onClick={onClose}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
