'use client';
import { CardVersions } from './card-versions';
import { Artwork } from './artwork';
import { CardConversation, type CardThreads } from './card-conversation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Scale, WandSparkles, ZoomIn, RotateCcw, History, ArrowDown, ArrowUp, CornerUpLeft, Ellipsis, Plus, X, Link2, Copy, CircleHelp, ArrowLeftRight, Check, GripVertical } from 'lucide-react';
import {
  Card,
  cardHref,
  Layout,
  editorContextFeedback,
  type EditorContext,
  canonical,
  editorProperties,
  isDraftDirty,
  propertyValue,
  reminderFor,
  ruleVariants,
  validateDraft,
  type DraftSession,
  type DraftCommand,
  type EditorProperty,
  type FieldPatch,
  type SerializableKeyword,
} from '@kindred-paths/shared';
import { LiveCardPreview } from '@/components/live-card-preview';
import { RuleFields } from './rule-fields';
import { addBullet, addLoyalty, moveRule, sortLoyalty } from '@/core/editor/rule-fields';
import { TextCodeHelp } from './text-code-help';
import { EditorDialog } from './dialog';
import { colorLabel, editorCommands, type EditorCommand } from './editor-commands';
import { CostValue, ManaEditor } from './mana-editor';
import { ColorChoices, TagsEditor, TypesEditor } from './field-editors';
import './editor.css';

const labels: Record<EditorProperty, string> = {
  layout: 'Layout',
  rarity: 'Rarity',
  collectorNumber: 'Collector number',
  tags: 'Tags',
  types: 'Types / token',
  subtypes: 'Subtypes',
  pt: 'Power / toughness',
  loyalty: 'Starting loyalty',
  manaCost: 'Mana cost',
  givenColors: 'Color indicator',
  rules: 'Rules',
  supertype: 'Supertype',
  name: 'Name',
  art: 'Artwork reference',
  setting: 'Art setting',
  artFocus: 'Art focus',
};
export type CardEditorProps = {
  state: DraftSession;
  threads: CardThreads;
  leadingAction?: React.ReactNode;
  onChange: (command: DraftCommand) => void;
  onSave: () => Promise<void>;
  onNew: () => void;
  onClone: () => void;
  onClose: () => void;
  onCompare?: () => void;
  context?: EditorContext;
  faceRequest?: { index: number };
  saving?: boolean;
  saveError?: string;
};

export function CardEditor({
  state,
  threads,
  leadingAction,
  onChange,
  onSave,
  onNew,
  onClone,
  onClose,
  onCompare,
  context,
  faceRequest,
  saving,
  saveError,
}: CardEditorProps) {
  const [face, setFace] = useState(faceRequest?.index ?? 0),
    [dialog, setDialog] = useState<'commands' | 'mana' | 'types' | 'enlarge' | 'shortcuts' | 'text-codes' | 'versions' | null>(null),
    [commandQuery, setCommandQuery] = useState('');
  const [commandIndex, setCommandIndex] = useState(0),
    [dialogTarget, setDialogTarget] = useState('types'),
    [previewGeneration, setPreviewGeneration] = useState(0);
  const [keywords, setKeywords] = useState<SerializableKeyword[]>([]),
    [notice, setNotice] = useState(''),
    [focusedRule, setFocusedRule] = useState(0);
  const [chatOpen, setChatOpen] = useState(() => !!threads.get(state.card.cid)?.turns.length || !!threads.get(state.card.cid)?.prompt);
  const balance = useRef<(() => void) | null>(null);
  const [rawRules, setRawRules] = useState(false);
  const [drag, setDrag] = useState<{ from: number; to: number; revision: number }>();
  const root = useRef<HTMLDivElement>(null),
    form = useRef<HTMLDivElement>(null),
    artDetails = useRef<HTMLDetailsElement>(null),
    details = useRef<HTMLDetailsElement>(null),
    faceScroll = useRef<Record<number, number>>({});
  const layout = new Layout(state.card.layout);
  const activeFace = Math.min(face, state.card.faces.length - 1),
    f = state.card.faces[activeFace];
  const errors = useMemo(
    () => [
      ...validateDraft(state.card),
      ...(state.isNew
        ? state.card.faces.flatMap((face, index) =>
          ['New Card', 'Other Side'].includes(face.name)
            ? [
              {
                face: index,
                property: 'name' as const,
                message: 'Give this face a name before creating the card',
              },
            ]
            : [],
        )
        : []),
    ],
    [state.card, state.isNew],
  );
  const explanation = useMemo(() => {
    try {
      return new Card(state.card).faces[activeFace].explain();
    } catch {
      return 'Complete the highlighted fields to see the derived card explanation.';
    }
  }, [state.card, activeFace]);
  const dirty = isDraftDirty(state);
  // Only the phone layout scrolls the preview and fields together. Reading
  // a saved card there needs no CardConjurer session, even when flipping it.
  const [previewMode, setPreviewMode] = useState<'measure' | 'browse' | 'live'>('measure');
  const startPreview = () => setPreviewMode('live');
  useEffect(() => {
    if (previewMode === 'live') return;
    if (dirty || previewGeneration) { startPreview(); return; }
    const fields = form.current!;
    const observer = new ResizeObserver(() => {
      if (getComputedStyle(fields).overflowY !== 'visible') startPreview();
      else setPreviewMode(mode => mode === 'measure' ? 'browse' : mode);
    });
    observer.observe(fields.parentElement!);
    return () => observer.disconnect();
  }, [dirty, previewGeneration, previewMode, activeFace]);
  const [copied, setCopied] = useState('');
  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(''), 1800);
    return () => clearTimeout(timeout);
  }, [copied]);
  const copy = async (kind: 'id' | 'url') => {
    const cid = state.card.cid;
    const url = new URL(cardHref(cid, state.card.faces[0].name, activeFace), window.location.origin);
    const text = kind === 'id' ? cid : url.href;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
    } catch { window.prompt('Copy card ' + kind, text); }
  };
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/editor/mechanics', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then(setKeywords)
      .catch(() => {});
    return () => {
      controller.abort();
    };
  }, []);
  const set = (patch: FieldPatch, coalesce?: string) =>
    onChange({
      type: 'set',
      patch: { face: activeFace, ...patch },
      coalesce: coalesce ? `${activeFace}:${coalesce}` : undefined,
    });
  // Narrow editors scroll the preview and fields together. Wider editors scroll just the form.
  const scrollRegion = () => {
    const fields = form.current;
    return fields && getComputedStyle(fields).overflowY === 'visible' ? fields.parentElement : fields;
  };
  const switchFace = (next: number) => {
    setDrag(undefined);
    faceScroll.current[activeFace] = scrollRegion()?.scrollTop ?? 0;
    setFace(next);
    requestAnimationFrame(() => {
      const region = scrollRegion();
      if (region) region.scrollTop = faceScroll.current[next] ?? 0;
    });
  };
  useEffect(() => {
    if (faceRequest) switchFace(faceRequest.index);
  }, [faceRequest]);
  const focus = (property: EditorProperty | 'ai', targetFace = activeFace) => {
    if (targetFace !== activeFace) switchFace(targetFace);
    if (property === 'ai') setChatOpen(true);
    if (property === 'manaCost') {
      setDialog('mana');
      return;
    }
    if (['types', 'subtypes', 'supertype'].includes(property)) {
      setDialogTarget(property);
      setDialog('types');
      return;
    }
    if (['art', 'setting', 'artFocus'].includes(property) && artDetails.current) artDetails.current.open = true;
    if (['collectorNumber', 'tags'].includes(property) && details.current)
      details.current.open = true;
    requestAnimationFrame(() => {
      const target = property === 'ai'
        ? root.current?.querySelector<HTMLTextAreaElement>('.ai-composer textarea')
        : root.current?.querySelector<HTMLElement>(
          `[data-field="${property}"] input, [data-field="${property}"] textarea, [data-field="${property}"] select, [data-field="${property}"] button`,
        );
      if (target) {
        target.focus();
        target.scrollIntoView({ block: 'nearest' });
      } else
        setNotice(
          `${labels[property as EditorProperty] ?? property} is not used by this face. Its saved value is still available through Revert.`,
        );
    });
  };
  const rules = f.rules ?? [];
  const commands = editorCommands(state, activeFace);
  const run = (command: EditorCommand) => {
    if (command.disabled) return;
    setDialog(null);
    const action = command.action;
    if (action.type === 'focus') {
      requestAnimationFrame(() => focus(action.property, action.face));
    } else if (action.type === 'save') {
      if (!errors.length && dirty && !saving) void onSave();
      else setNotice(errors.length ? 'Resolve the listed errors before saving' : 'No unsaved changes');
    } else if (action.type === 'new') onNew();
    else if (action.type === 'clone') onClone();
    else if (action.type === 'balance') {
      setChatOpen(true);
      balance.current?.();
    }
    else if (action.type === 'versions') setDialog('versions');
    else if (action.type === 'summary') {
      void navigator.clipboard.writeText(explanation).then(() => setNotice('Copied card summary'))
        .catch(() => window.prompt('Copy card summary', explanation));
    }
    else if (action.type === 'close') onClose();
    else if (action.type === 'compare') onCompare?.();
    else if (action.type === 'flip') switchFace(1 - activeFace);
    else if (action.type === 'refresh') {
      setPreviewGeneration((n) => n + 1);
    } else if (action.type === 'enlarge') requestAnimationFrame(() => setDialog('enlarge'));
    else {
      onChange(action);
      if (command.id.startsWith('add-') && action.type === 'set' && Array.isArray(action.patch.value)) {
        const index = action.patch.value.findIndex(rule => !rules.includes(rule));
        requestAnimationFrame(() => form.current?.querySelectorAll('.rule-block')[index]
          ?.querySelector<HTMLElement>('.bullet-name, textarea')?.focus());
      }
    }
  };
  const runId = (id: string) => {
    const command = commands.find((c) => c.id === id);
    if (command) run(command);
  };
  const walker = f.types.includes('planeswalker');
  const sorted = walker ? sortLoyalty(rules) : rules;
  const loyalty = walker ? addLoyalty(rules) : undefined;
  const special: EditorCommand = {
    id: walker ? 'add-loyalty' : 'add-bullet',
    label: walker ? 'Add loyalty ability' : 'Add bullet',
    disabled: walker && !loyalty ? 'Three loyalty abilities maximum' : undefined,
    action: {
      type: 'set',
      patch: { property: 'rules', face: activeFace, value: walker ? loyalty : addBullet(rules) },
    },
  };
  const shift = (i: number, offset: number) => {
    let to = i + offset;
    if (!rawRules && offset > 0 && rules[i]?.variant !== 'inline-reminder')
      while (rules[to]?.variant === 'inline-reminder') to += 1;
    return moveRule(rules, i, to, rawRules);
  };
  const ruleActions: EditorCommand[] = [
    special,
    ...(['ability', 'keyword', 'flavor', 'inline-reminder', 'card-type-reminder'] as const).map(
      (variant) => ({
        id: `add-${variant}`,
        label: `Add ${variant} · ${layout.isDualFaceLayout() ? layout.faceLabel(activeFace) : 'Card'}`,
        action: {
          type: 'set' as const,
          patch: {
            property: 'rules' as const,
            face: activeFace,
            value:
              variant === 'card-type-reminder'
                ? [{ variant, content: '' }, ...(f.rules ?? [])]
                : walker && (variant === 'ability' || variant === 'keyword')
                  ? sortLoyalty([...rules, { variant, content: '' }])
                  : [...rules, { variant, content: '' }],
          },
        },
      }),
    ),
    ...([-1, 1] as const).map((offset) => ({
      id: `move-rule-${offset}`,
      label: `Move focused rule ${offset < 0 ? 'up' : 'down'}`,
      disabled: !shift(focusedRule, offset) ? 'No adjacent rule' : undefined,
      action: {
        type: 'set' as const,
        patch: {
          property: 'rules' as const,
          face: activeFace,
          value: shift(focusedRule, offset)?.value,
        },
      },
    })),
    {
      id: 'remove-rule',
      label: 'Remove focused rule',
      disabled: !f.rules?.[focusedRule] ? 'No focused rule' : undefined,
      action: {
        type: 'set',
        patch: { property: 'rules', face: activeFace, value: f.rules?.filter((_, i) => i !== focusedRule) },
      },
    },
    {
      id: 'autofill',
      label: 'Autofill focused reminder',
      disabled:
        !reminderFor(state.card, activeFace, focusedRule, keywords) ||
        f.rules?.[focusedRule]?.variant !== 'inline-reminder'
          ? 'Focus a recognized inline reminder'
          : undefined,
      action: {
        type: 'set',
        patch: {
          property: 'ruleText',
          face: activeFace,
          ruleIndex: focusedRule,
          value: reminderFor(state.card, activeFace, focusedRule, keywords) ?? '',
        },
      },
    },
  ];
  const filteredCommands = [...commands, ...ruleActions].filter((c) =>
    commandQuery
      .toLowerCase()
      .split(/\s+/)
      .every((word) => `${c.label} ${c.keywords ?? ''}`.toLowerCase().includes(word)),
  );
  useEffect(() => {
    const openMenu = () => form.current?.querySelector<HTMLDetailsElement>('.rule-menu[open]');
    const dismiss = (event: Event) => {
      const menu = openMenu();
      if (menu && !menu.contains(event.target as Node)) menu.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const menu = openMenu();
      if (!menu) return;
      event.preventDefault();
      menu.open = false;
      menu.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss, true);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  const openCommands = () => {
    setCommandQuery('');
    setCommandIndex(0);
    setDialog('commands');
  };
  useEffect(() => {
    const handleCommand = (event: KeyboardEvent) => {
      if (event.defaultPrevented || root.current?.closest('[inert]') || document.querySelector('dialog[open]')) return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing) return;
      const key = event.key.toLowerCase();
      if (key === 'i' && layout.isDualFaceLayout()) {
        event.preventDefault();
        switchFace(1 - activeFace);
      } else if (key === 'j') {
        event.preventDefault();
        focus('ai');
      } else if (key === 'k') {
        event.preventDefault();
        openCommands();
      }
    };
    window.addEventListener('keydown', handleCommand);
    return () => window.removeEventListener('keydown', handleCommand);
  }, [activeFace, state.card.layout]);
  useEffect(() => {
    if (state.isNew && state.revision === 0)
      form.current?.querySelector<HTMLInputElement>('[data-field="name"] input')?.select();
  }, [state.card.cid]);
  const property = (p: EditorProperty, children: React.ReactNode, className = '') => {
    const label = p === 'givenColors' ? colorLabel(state.card.isToken) : labels[p];
    const changed =
      canonical(propertyValue(state.card, p, activeFace)) !==
      canonical(propertyValue(state.baseline, p, activeFace));
    return (
      <div className={`editor-property ${changed ? 'changed' : ''} ${className}`} data-field={p}>
        {children}
        {changed && (
          <button
            className="property-revert"
            title={`Revert ${label}`}
            aria-label={`Revert ${label}`}
            onClick={() => onChange({ type: 'revert', property: p, face: activeFace })}
          >
            <CornerUpLeft size={13} />
          </button>
        )}
      </div>
    );
  };
  return (
    <div
      ref={root}
      className="card-editor"
      data-editor-cid={state.card.cid}
      data-draft={JSON.stringify(state.card)}
      data-revision={state.revision}
      onKeyDown={(e) => {
        if (!(e.metaKey || e.ctrlKey)) return;
        if (e.key.toLowerCase() === 's') {
          e.preventDefault();
          runId('save');
        }
        if (e.key.toLowerCase() === 'z' && !(e.target as HTMLElement).closest('.editor-ai, dialog')) {
          e.preventDefault();
          onChange({ type: e.shiftKey ? 'redo' : 'undo' });
        }
      }}
    >
      <header className="editor-heading">
        <div className="editor-identity">
          {leadingAction}
          <span className={`dirty-dot ${dirty ? '' : 'saved'}`} />
          <span role="status">{saving ? 'Saving…' : state.isNew ? 'New card · Unsaved' : dirty ? 'Unsaved draft' : 'Saved'}</span>
          <button className="copy-card" aria-label="Copy card ID" title={'Copy card ID · ' + state.card.cid} onClick={() => void copy('id')}>
            <span className="editor-cid">{state.card.cid}</span>{copied === 'id' ? <Check size={14} /> : <Copy size={13} />}
          </button>
          <button className="copy-card" aria-label="Copy card URL" title={state.isNew ? 'Save first to share a link' : 'Copy card URL'}
            disabled={state.isNew} onClick={() => void copy('url')}>
            {copied === 'url' ? <Check size={14} /> : <Link2 size={16} />}
          </button>
          {copied && <span className="sr-only" role="status">Copied card {copied}</span>}
        </div>
        <div className="editor-heading-actions">
          <button
            className="quiet-button"
            aria-label="Undo"
            title="Undo · ⌘Z"
            disabled={!state.past.length}
            onClick={() => runId('undo')}
          >
            <CornerUpLeft size={16} />
          </button>
          <button
            className="quiet-button"
            aria-label="Redo"
            title="Redo · ⇧⌘Z"
            disabled={!state.future.length}
            onClick={() => runId('redo')}
          >
            <CornerUpLeft size={16} className="rotate-180" />
          </button>
          <button className="quiet-button" aria-label="Reset card changes" title="Reset card changes · can be undone"
            disabled={saving || canonical(state.card) === canonical(state.baseline)} onClick={() => runId('revertAll')}>
            <RotateCcw size={15} />
          </button>
          {!state.isNew && <button className="quiet-button" aria-label="Card history" title="Card history"
            onClick={() => runId('versions')}><History size={16} /></button>}
          <button className="quiet-button" title={state.card.tags?.balanced ? 'Balance reviewed · check again' : 'Compare with recent sets · /balance'}
            aria-label="Check balance" data-balanced={!!state.card.tags?.balanced} onClick={() => runId('balance')}>
            <Scale size={16} />
          </button>
          <button className="quiet-button" title="Card chat · ⌘J" aria-label="Card chat" aria-expanded={chatOpen}
            onClick={() => chatOpen ? setChatOpen(false) : focus('ai')}><WandSparkles size={16} /></button>
          <button className="quiet-button" aria-label="Keyboard shortcuts" title="Keyboard shortcuts"
            onClick={() => setDialog('shortcuts')}>
            <CircleHelp size={16} />
          </button>
          <button className="command-trigger" onClick={openCommands} aria-keyshortcuts="Meta+K Control+K">
            Commands <kbd>⌘ K</kbd>
          </button>
          <button
            className="save-button"
            disabled={
              !dirty ||
              !!errors.length ||
              saving ||
              (state.isNew && state.card.faces.some((face) => ['New Card', 'Other Side'].includes(face.name)))
            }
            onClick={() => void onSave()}
          >
            Save
          </button>
          <button className="quiet-button close-editor" aria-label="Close editor" onClick={onClose}>
            <X size={17} />
          </button>
        </div>
      </header>
      {state.card.faces.length > 1 && (
        <div className="face-switcher" role="group" aria-label="Editing face">
          <button title="Switch face · ⌘I" aria-label="Switch face" aria-keyshortcuts="Meta+I Control+I"
            onClick={() => switchFace(1 - activeFace)}><ArrowLeftRight size={15} /></button>
          {state.card.faces.map((item, i) => (
            <button key={i} aria-pressed={activeFace === i} onClick={() => switchFace(i)}>
              <span>
                {layout.faceLabel(i)}
              </span>
              {item.name || 'Untitled face'}
            </button>
          ))}
        </div>
      )}
      {(errors.length > 0 || saveError) && (
        <div className="editor-errors" role="alert">
          {saveError && (
            <p>
              {saveError}{' '}
              {onCompare && (
                <button className="text-button" onClick={onCompare}>
                  Compare saved version
                </button>
              )}
            </p>
          )}
          {errors.map((e, i) => (
            <button key={i} onClick={() => focus(e.property, e.face ?? activeFace)}>
              {e.face === undefined || !layout.isDualFaceLayout() ? '' : layout.faceLabel(e.face) + ' · '}
              {labels[e.property] ?? 'Card'} · {e.property === 'name' && !state.card.faces[e.face ?? 0]?.name
                ? 'Enter a card name before saving.' : e.message}
            </button>
          ))}
        </div>
      )}
      {(notice || state.notice.length > 0) && (
        <div className="editor-notice" role="status">
          <span>{notice || state.notice.join(' · ').replaceAll('givenColors', colorLabel(state.card.isToken))}</span>
          {notice ? (
            <button aria-label="Dismiss notice" onClick={() => setNotice('')}>
              ×
            </button>
          ) : null}
        </div>
      )}
      {dialog === 'versions' && <CardVersions state={state} close={() => setDialog(null)} />}
      <div className="editor-body" onScroll={event => {
        if (previewMode !== 'live' && event.currentTarget.scrollTop > 16) startPreview();
      }}>
        <aside className="editor-preview" data-dual={layout.isDualRenderLayout()}>
          <button className="inspect-card" aria-label="Inspect card" title="Inspect at full resolution" onClick={() => setDialog('enlarge')}>
            <ZoomIn size={17} />
          </button>
          <div className="editor-preview-images" data-active-face={activeFace}>
            <LiveCardPreview
              key={previewGeneration}
              mode={dirty || previewGeneration ? 'live' : previewMode}
              onSavedError={startPreview}
              card={state.card}
              savedCard={state.isNew ? undefined : state.baseline} dirty={dirty}
              activeFace={activeFace}
              onFaceSelect={switchFace}
            />
          </div>
        </aside>
        <div className="editor-form" ref={form} key={activeFace} onFocus={startPreview}>
          {context && (
            <p className="editor-advisory" role="status">
              {editorContextFeedback(state.card, context)}
            </p>
          )}
          {property(
            'name',
            <input
              className="card-name-input"
              aria-label="Card name"
              placeholder="Card name"
              value={f.name}
              onChange={(e) => set({ property: 'name', value: e.target.value }, 'name')}
            />,
          )}
          <div className="card-value-row">
            {property(
              'manaCost',
              <button className="cost-button" onClick={() => setDialog('mana')} aria-label="Edit mana cost">
                <CostValue face={f} />
              </button>,
            )}
            {property(
              'rarity',
              <select
                aria-label="Rarity"
                value={state.card.rarity}
                onChange={(e) => runId(`rarity-${e.target.value}`)}
              >
                {['common', 'uncommon', 'rare', 'mythic'].map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>,
            )}
            {property(
              'layout',
              <select
                aria-label="Layout"
                value={state.card.layout}
                onChange={(e) => {
                  setFace(0);
                  runId(`layout-${e.target.value}`);
                }}
              >
                {['normal', 'modal', 'adventure', 'transform'].map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>,
            )}
          </div>
          {property(
            'types',
            <button
              className="type-line-button"
              onClick={() => setDialog('types')}
              aria-label="Edit types and subtypes"
            >
              {[f.supertype, state.card.isToken ? 'token' : '', ...f.types].filter(Boolean).join(' ')}
              {f.subtypes?.length ? ` — ${f.subtypes.join(' ')}` : ''}
              <span>⌄</span>
            </button>,
          )}
          <div className="stats-row">
            {f.pt &&
              property(
                'pt',
                <>
                  <input
                    aria-label="Power"
                    value={f.pt.power}
                    onChange={(e) =>
                      /^(?:[0-9]*|\*)$/.test(e.target.value) &&
                      set(
                        {
                          property: 'pt',
                          value: {
                            ...f.pt,
                            power: e.target.value === '*' ? '*' : Math.max(0, Number(e.target.value)),
                          },
                        },
                        'pt',
                      )
                    }
                  />
                  <span>/</span>
                  <input
                    aria-label="Toughness"
                    value={f.pt.toughness}
                    onChange={(e) =>
                      /^(?:[0-9]*|\*)$/.test(e.target.value) &&
                      set(
                        {
                          property: 'pt',
                          value: {
                            ...f.pt,
                            toughness: e.target.value === '*' ? '*' : Math.max(0, Number(e.target.value)),
                          },
                        },
                        'pt',
                      )
                    }
                  />
                  <details className="stat-presets" onClick={e => {
                    if ((e.target as HTMLElement).closest('button')) e.currentTarget.open = false;
                  }}>
                    <summary aria-label="Power and toughness presets">Presets ⌄</summary>
                    <div>
                      {Array.from({ length: 7 }, (_, n) => (
                        <button
                          key={n}
                          onClick={() => set({ property: 'pt', value: { power: n, toughness: n } })}
                        >
                          {n}/{n}
                        </button>
                      ))}
                    </div>
                  </details>
                </>,
              )}
            {f.loyalty !== undefined &&
              property(
                'loyalty',
                <>
                  <span className="muted">Loyalty</span>
                  <input
                    aria-label="Starting loyalty"
                    type="number"
                    min="0"
                    value={f.loyalty}
                    onChange={(e) => set({ property: 'loyalty', value: Number(e.target.value) }, 'loyalty')}
                  />
                  <details className="stat-presets" onClick={e => {
                    if ((e.target as HTMLElement).closest('button')) e.currentTarget.open = false;
                  }}>
                    <summary aria-label="Loyalty presets">Presets ⌄</summary>
                    <div>
                      {Array.from({ length: 7 }, (_, n) => (
                        <button key={n} onClick={() => set({ property: 'loyalty', value: n + 1 })}>
                          {n + 1}
                        </button>
                      ))}
                    </div>
                  </details>
                </>,
              )}
            {f.givenColors !== undefined &&
              property(
                'givenColors',
                <ColorChoices colors={f.givenColors} token={state.card.isToken}
                  onChange={value => set({ property: 'givenColors', value })} />,
                'color-property',
              )}
          </div>
          {property(
            'rules',
            <div className="rules-editor">
              <div className="rule-modes">
                <span>Rules</span>
                {walker && sorted.some((r, i) => r !== rules[i]) &&
                  <button className="text-button" onClick={() => set({ property: 'rules', value: sorted })}>Sort by cost</button>}
                <button aria-pressed={!rawRules} onClick={() => setRawRules(false)}>Fields</button>
                <button aria-pressed={rawRules} onClick={() => setRawRules(true)}>Raw text</button>
              </div>
              {rules.map((rule, i) => (
                <div className={`rule-block ${rule.variant}`} key={i} onFocus={() => setFocusedRule(i)}>
                  {drag && drag.to === i && i !== drag.from && (
                    <span className={drag.from < i ? 'drop-after' : 'drop-before'} />
                  )}
                  <RuleFields rule={rule} number={i + 1} raw={rawRules} walker={walker} next={rules[i + 1]}
                    onChange={(value, field) =>
                      set({ property: 'ruleText', ruleIndex: i, value }, field && `rule-${i}-${field}`)}
                    grip={rules.length > 1 && <button className="rule-grip" aria-label={`Drag rule ${i + 1}`}
                      title="Drag to reorder · use ↑ or ↓ to move"
                      onKeyDown={e => {
                        if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
                        e.preventDefault();
                        const offset = e.key === 'ArrowUp' ? -1 : 1;
                        const moved = shift(i, offset);
                        if (!moved) return;
                        run(ruleActions.find(c => c.id === 'move-rule-' + offset)!);
                        form.current?.querySelectorAll<HTMLButtonElement>('.rule-grip')[moved.index]?.focus();
                      }}
                      onPointerDown={e => {
                        if (e.button || !e.isPrimary) return;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        setDrag({ from: i, to: i, revision: state.revision });
                      }}
                      onPointerMove={e => {
                        if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                        const region = scrollRegion()!;
                        const bounds = region.getBoundingClientRect();
                        if (e.clientY < bounds.top + 30) region.scrollTop -= 14;
                        if (e.clientY > bounds.bottom - 30) region.scrollTop += 14;
                        const blocks = [...region.querySelectorAll('.rule-block')];
                        const to = blocks.findIndex(block => e.clientY < block.getBoundingClientRect().bottom + 4);
                        setDrag({ ...drag, to: to < 0 ? blocks.length - 1 : to });
                      }}
                      onLostPointerCapture={() => setDrag(undefined)}
                      onPointerUp={() => {
                        if (!drag || drag.from === drag.to || state.revision !== drag.revision) return;
                        const moved = moveRule(rules, drag.from, drag.to, rawRules);
                        if (!moved) return;
                        set({ property: 'rules', value: moved.value });
                        setFocusedRule(moved.index);
                      }}><GripVertical size={14} /></button>}
                  />
                  <details className="rule-menu"
                    onClick={event => {
                      if ((event.target as Element).closest('button')) event.currentTarget.open = false;
                    }}
                    onChange={event => { event.currentTarget.open = false; }}
                  >
                    <summary aria-label={`Actions for rule ${i + 1}`}>
                      <Ellipsis size={16} />
                    </summary>
                    <div className="rule-toolbar">
                      <select
                        aria-label={`Variant for rule ${i + 1}`}
                        value={rule.variant}
                        onChange={(e) =>
                          set({
                            property: 'rules',
                            value: f.rules!.map((r, n) =>
                              n === i
                                ? {
                                  ...r,
                                  variant: e.target.value,
                                  content:
                                      e.target.value === 'keyword' ? r.content.toLowerCase() : r.content,
                                }
                                : r,
                            ),
                          })
                        }
                      >
                        {ruleVariants.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                      <button
                        aria-label={`Move rule ${i + 1} up`}
                        disabled={!i}
                        onClick={() => run(ruleActions.find((c) => c.id === 'move-rule--1')!)}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        aria-label={`Move rule ${i + 1} down`}
                        disabled={!shift(i, 1)}
                        onClick={() => run(ruleActions.find((c) => c.id === 'move-rule-1')!)}
                      >
                        <ArrowDown size={14} />
                      </button>
                      <button
                        aria-label={`Delete rule ${i + 1}`}
                        onClick={() => run(ruleActions.find((c) => c.id === 'remove-rule')!)}
                      >
                        <X size={14} />
                      </button>
                      <button
                        aria-label={`Insert ability before rule ${i + 1}`}
                        onClick={() => {
                          const rules = [...f.rules!];
                          rules.splice(i, 0, { variant: 'ability', content: '' });
                          set({ property: 'rules', value: rules });
                        }}
                      >
                        <Plus size={14} />
                      </button>
                      {rule.variant === 'inline-reminder' && (
                        <button
                          className="text-button"
                          disabled={!reminderFor(state.card, activeFace, i, keywords)}
                          onClick={() => run(ruleActions.find((c) => c.id === 'autofill')!)}
                        >
                          Autofill
                        </button>
                      )}
                    </div>
                  </details>
                </div>
              ))}
              <div className="add-rule-row">
                <button
                  className="text-button"
                  onClick={() => run(ruleActions.find((c) => c.id === 'add-ability')!)}
                >
                  <Plus size={14} /> Add ability
                </button>
                <button
                  className="text-button"
                  onClick={() => run(ruleActions.find((c) => c.id === 'add-keyword')!)}
                >
                  Keyword
                </button>
                {!special.disabled && <button className="text-button" aria-label={special.label}
                  onClick={() => run(special)}>
                  {walker ? 'Loyalty' : 'Bullet'}
                </button>}
                {!walker && <button
                  className="text-button"
                  onClick={() => run(ruleActions.find((c) => c.id === 'add-flavor')!)}
                >
                  Flavor
                </button>}
                <button className="text-button code-help-trigger" aria-label="Text formatting help"
                  title="Text codes and mana symbols" onClick={() => setDialog('text-codes')}>
                  <CircleHelp size={15} /><span>Text codes</span>
                </button>
              </div>
            </div>,
            'rules-property',
          )}
          {!(state.card.layout === 'adventure' && activeFace === 1) && (
            <details ref={artDetails} className="editor-details">
              <summary>Artwork <span>Image, positioning &amp; scene</span></summary>
              <div className="details-fields">
                {property(
                  'art',
                  <Artwork key={activeFace} face={activeFace} card={state.card} change={onChange} />,
                )}
                {property(
                  'setting',
                  <label>
                    Art setting
                    <textarea
                      aria-label="Art setting"
                      rows={3}
                      value={String(state.card.tags?.[activeFace ? 'setting-back' : 'setting'] ?? '')}
                      onChange={(e) => set({ property: 'setting', value: e.target.value }, 'setting')}
                    />
                  </label>,
                )}
              </div>
            </details>
          )}
          <details ref={details} className="editor-details">
            <summary>
              Details <span>{state.card.tags?.createdAt ? 'Created ' + state.card.tags.createdAt : 'Tags & visibility'}</span>
            </summary>
            <div className="details-fields">
              <label className="public-tag">
                <input type="checkbox" checked={state.card.tags?.public === true} onChange={event => {
                  const next = { ...state.card.tags };
                  if (event.target.checked) next.public = true;
                  else delete next.public;
                  set({ property: 'tags', value: Object.keys(next).length ? next : undefined });
                }} />
                Show in public gallery
                <small>Anyone can view this card after you save.</small>
              </label>
              {property(
                'collectorNumber',
                <label>
                  Collector number
                  <input
                    type="number"
                    min="1"
                    aria-label="Collector number"
                    value={state.card.collectorNumber}
                    onChange={(e) =>
                      set({ property: 'collectorNumber', value: Math.max(1, Number(e.target.value)) })
                    }
                  />
                </label>,
              )}
              <label>
                Rules font size
                <input
                  type="number"
                  min="0"
                  aria-label="Rules font size"
                  placeholder="Automatic"
                  value={
                    state.card.tags?.['fs/rules'] === undefined ? '' : Number(state.card.tags['fs/rules'])
                  }
                  onChange={(e) => {
                    const tags = { ...state.card.tags };
                    const size = Number(e.target.value);
                    if (size > 0) tags['fs/rules'] = size;
                    else delete tags['fs/rules'];
                    set({ property: 'tags', value: tags });
                  }}
                />
              </label>
              {property(
                'tags',
                <>
                  <span className="field-label">Tags</span>
                  <TagsEditor
                    tags={state.card.tags}
                    onChange={(value) => set({ property: 'tags', value }, 'tags')}
                  />
                </>,
              )}
              <details>
                <summary>Card data & explanation</summary>
                <p className="field-help whitespace-pre-line">{explanation}</p>
                <pre className="card-data">{JSON.stringify(state.card, null, 2)}</pre>
              </details>
              <details>
                <summary>Revert a property</summary>
                <div className="revert-list">
                  {editorProperties.map((p) => (
                    <button
                      key={p}
                      className="text-button"
                      onClick={() => onChange({ type: 'revert', property: p, face: activeFace })}
                    >
                      {labels[p]}
                    </button>
                  ))}
                </div>
              </details>
              <div className="choice-row">
                <button className="text-button" onClick={() => runId('clone')}>
                  Clone card
                </button>
                <button className="text-button" onClick={() => runId('delete')}>
                  {state.card.tags?.deleted ? 'Restore card' : 'Delete'}
                </button>
              </div>
            </div>
          </details>
        </div>
      </div>
      <CardConversation open={chatOpen} balance={balance} state={state} activeFace={activeFace} onChange={onChange} threads={threads} />
      {dialog === 'text-codes' && <TextCodeHelp onClose={() => setDialog(null)} />}
      {dialog === 'shortcuts' && (
        <EditorDialog title="Keyboard shortcuts" onClose={() => setDialog(null)}>
          <dl className="shortcut-list">
            {[
              ['Switch card faces', '⌘ I'],
              ['Focus card chat', '⌘ J'],
              ['Search commands', '⌘ K'],
              ['Save card', '⌘ S'],
              ['Undo', '⌘ Z'],
              ['Redo', '⇧ ⌘ Z'],
              ['Move a focused rule', '↑ / ↓'],
              ['Send a message', 'Enter'],
              ['Start a new line', '⌘ Enter'],
            ].map(([label, keys]) => (
              <div key={label}><dt>{label}</dt><dd><kbd>{keys}</kbd></dd></div>
            ))}
          </dl>
          <p className="field-help">Use Ctrl in place of ⌘ on Windows and Linux. ⇧ means Shift.</p>
        </EditorDialog>
      )}
      {dialog === 'mana' && (
        <ManaEditor key={activeFace} face={f} set={set} onClose={() => setDialog(null)}
          onUndo={() => onChange({ type: 'undo' })} />
      )}
      {dialog === 'types' && (
        <EditorDialog title="Type line" initialFocus={dialogTarget} onClose={() => setDialog(null)}>
          <TypesEditor card={state.card} face={f} set={set} />
        </EditorDialog>
      )}
      {dialog === 'enlarge' && (
        <EditorDialog title="Inspect card" wide onClose={() => setDialog(null)}>
          <div className="inspect-preview">
            <LiveCardPreview nativeSize activeFace={activeFace} card={state.card} savedCard={state.isNew ? undefined : state.baseline} dirty={dirty} />
          </div>
        </EditorDialog>
      )}
      {dialog === 'commands' && (
        <EditorDialog title="Card commands" initialFocus="search" onClose={() => setDialog(null)}>
          <input
            className="command-search" data-dialog-field="search"
            autoFocus
            aria-label="Search commands"
            placeholder="Try “adventure”, “rarity”, or “back rules”…"
            value={commandQuery}
            onChange={(e) => {
              setCommandQuery(e.target.value);
              setCommandIndex(0);
            }}
            onKeyDown={(e) => {
              if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
                e.preventDefault();
                setCommandIndex((i) =>
                  Math.max(0, Math.min(filteredCommands.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))),
                );
              }
              if (e.key === 'Enter' && filteredCommands[commandIndex]) {
                e.preventDefault();
                run(filteredCommands[commandIndex]);
              }
            }}
          />
          <div className="command-results">
            {filteredCommands.map((command, i) => (
              <button
                key={command.id}
                className={i === commandIndex ? 'highlighted' : ''}
                disabled={!!command.disabled}
                onClick={() => run(command)}
              >
                {command.label}
                {command.disabled && <span>{command.disabled}</span>}
              </button>
            ))}
            {!filteredCommands.length && <p>No matching commands</p>}
          </div>
        </EditorDialog>
      )}
    </div>
  );
}
