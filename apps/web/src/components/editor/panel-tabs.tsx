'use client';
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
/** Shared visual/keyboard contract for editor and chat tabs. A single tab has no strip. */
export function PanelTabs({
  tabs,
  active,
  onSelect,
  onClose,
  label,
}: {
  tabs: { id: string; title: string; dirty?: boolean }[];
  active: string;
  onSelect: (id: string) => void;
  onClose?: (id: string) => void;
  label: string;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = strip.current;
    const tab = list?.querySelector('.panel-tab.is-active');
    if (!list || !tab) return;
    // The × is a sibling of the tab label. Bring both into the scrollport.
    const observer = new ResizeObserver(() => tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    observer.observe(list);
    observer.observe(tab);
    return () => observer.disconnect();
  }, [active, tabs.length]);
  if (tabs.length <= 1) return null;
  return (
    <div ref={strip} className="panel-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab, i) => (
        <div className={`panel-tab ${tab.id === active ? 'is-active' : ''}`} key={tab.id}
          onMouseDown={e => { if (e.button === 1 && onClose) e.preventDefault(); }}
          onAuxClick={e => {
            if (e.button !== 1 || !onClose) return;
            e.preventDefault();
            onClose(tab.id);
          }}
        >
          <button
            role="tab"
            aria-selected={tab.id === active}
            tabIndex={tab.id === active ? 0 : -1}
            onClick={() => onSelect(tab.id)}
            onKeyDown={(e) => {
              const next =
                e.key === 'ArrowRight'
                  ? (i + 1) % tabs.length
                  : e.key === 'ArrowLeft'
                    ? (i - 1 + tabs.length) % tabs.length
                    : e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? tabs.length - 1
                        : -1;
              if (next < 0) return;
              e.preventDefault();
              onSelect(tabs[next].id);
              (
                e.currentTarget.closest('[role=tablist]')?.querySelectorAll('[role=tab]')[next] as HTMLElement
              )?.focus();
            }}
          >
            <span>{tab.title}</span>
            {tab.dirty && <span className="dirty-dot" aria-label="Unsaved" />}
          </button>
          {onClose && (
            <button aria-label={`Close ${tab.title}`} className="tab-close" onClick={() => onClose(tab.id)}>
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
