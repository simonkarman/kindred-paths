'use client';
import { useEffect, useRef } from 'react';
export function EditorDialog({
  title,
  children,
  onClose,
  wide = false,
  initialFocus,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
  initialFocus?: string;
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
        <button className="quiet-button" aria-label={`Close ${title}`} onClick={onClose}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
