'use client';
import { appFetch } from '@/lib/app-fetch';
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ChevronUp, ChevronDown, Send, Zap } from 'lucide-react';
import {
  Layout, isDraftDirty, canonical, changedProperties, updateDraft, type DraftCommand, type DraftSession, type EditorAIResult,
} from '@kindred-paths/shared';
import { SymbolChanges } from '../symbol-changes';
import { KindredReply, ScryfallSources, ToolHelp, Thinking, composerKey } from '../kindred-reply';
import { CopyChat } from '../copy-chat';
import { ChatScreen, ExpandChat, NextMessage } from '../chat-screen';
import type { CardThread } from '@/core/ai/card-threads';
import { cardDiff } from '@/core/workspace/card-diff';
import { ProposalReview } from '../proposal-review';
import { SuggestionDiff } from '../suggestion-diff';
import { LiveCardPreview } from '../live-card-preview';
import { ModelPicker } from '../model-picker';

type Turn = {
  historical?: boolean;
  question: string;
  result: EditorAIResult;
  applied?: { revision: number; fields: string; label: string };
};
// The page caches unsent text. Completed exchanges live in the server's thread archive.
export type CardThreads = Map<string, { id: string; turns: Turn[]; prompt: string; model?: string }>;

export function resumeThread(threads: CardThreads, thread: CardThread) {
  const turns = thread.turns.map(({ question, result, chosen }) => {
    const option = chosen === undefined ? undefined : result.options[chosen];
    return { question, result, historical: true, applied: option && {
      revision: -1, label: option.label, fields: option.after && result.before
        ? changedProperties(result.before, option.after).join(', ')
        : option.patches.map(p => p.property).join(', '),
    } };
  });
  const previous = threads.get(thread.cid);
  threads.set(thread.cid, { id: thread.id, turns, prompt: previous?.id === thread.id ? previous.prompt : '', model: previous?.model });
}

function context(turn: Turn) {
  const { question, result, applied } = turn;
  const options = result.options.map((option, i) => {
    const changes = option.after && result.before
      ? cardDiff({ before: result.before, after: option.after }).map(({ path, after }) => [path, after ?? null])
      : option.patches;
    return 'Option ' + (i + 1) + ' · ' + option.label + ' — ' + option.reason + ' ' + JSON.stringify(changes).slice(0, 1500);
  });
  return { question, answer: [result.message, ...options].join('\n').slice(0, 12000),
    applied: applied && applied.label + ' · ' + applied.fields };
}

export function CardConversation({ state, activeFace, onChange, threads, open, balance }: {
  open: boolean; balance: React.RefObject<(() => void) | null>;
  state: DraftSession; activeFace: number; onChange: (command: DraftCommand) => void; threads: CardThreads;
}) {
  const { cid } = state.card;
  const layout = new Layout(state.card.layout);
  const [id, setId] = useState(() => threads.get(cid)?.id ?? crypto.randomUUID());
  const [choiceError, setChoiceError] = useState(false);
  const [turns, setTurns] = useState<Turn[]>(() => threads.get(cid)?.turns ?? []);
  const [model, setModel] = useState<string | undefined>(() => threads.get(cid)?.model);
  const [prompt, setPrompt] = useState(() => threads.get(cid)?.prompt ?? '');
  const [question, setQuestion] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [error, setError] = useState('');
  const [full, setFull] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const aiController = useRef<AbortController | null>(null);
  const current = useRef(state);
  current.current = state;
  const transcript = useRef<HTMLDivElement>(null);
  useEffect(() => {
    threads.set(cid, { id, turns, model, prompt: prompt || (aiBusy ? question : '') });
  }, [threads, cid, id, turns, prompt, model, aiBusy, question]);
  useEffect(() => () => aiController.current?.abort(), []);
  useEffect(() => {
    const panel = transcript.current;
    if (!panel) return;
    const last = panel.lastElementChild;
    panel.scrollTop = last && last.clientHeight > panel.clientHeight
      ? panel.scrollHeight - last.clientHeight : panel.scrollHeight;
  }, [turns, aiBusy, collapsed, full]);

  const apply = (turn: Turn, index: number, turnIndex = turns.length) => {
    const draft = current.current;
    if (draft.revision !== turn.result.revision ||
        (turn.result.before && canonical(draft.card) !== canonical(turn.result.before))) return turn;
    const option = turn.result.options[index];
    const command: DraftCommand = option.after
      ? { type: 'replace', card: option.after }
      : { type: 'patch', patches: option.patches };
    const next = updateDraft(draft, command);
    onChange(command);
    void appFetch('/api/editor/threads', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, index: turnIndex, chosen: index }),
    }).then(response => { if (!response.ok) setChoiceError(true); }).catch(() => setChoiceError(true));
    return { ...turn, applied: { revision: next.revision, label: option.label,
      fields: changedProperties(draft.card, next.card).join(', ') } };
  };

  const submitAI = async (mode: 'change' | 'options' = 'options', message = prompt) => {
    if (!message.trim() || aiController.current) return;
    const controller = new AbortController();
    aiController.current = controller;
    setCollapsed(false);
    setQuestion(message);
    if (message === prompt) setPrompt('');
    setAiBusy(true);
    setError('');
    try {
      const response = await appFetch('/api/editor/ai', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({
          card: state.card, baseline: state.baseline, isNew: state.isNew, revision: state.revision,
          thread: { id, length: turns.length },
          face: activeFace, model, mode, prompt: message, history: turns.slice(-12).map(context),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (controller.signal.aborted) return;
      const turn: Turn = { question: message, result };
      const answer = mode === 'change' && result.options.length === 1 && result.options[0].quick ? apply(turn, 0) : turn;
      setTurns(old => [...old, answer]);
    } catch (e) {
      if (!controller.signal.aborted) {
        setError((e as Error).message);
        setPrompt(text => text || message);
      }
    } finally {
      if (aiController.current === controller) {
        setAiBusy(false);
        aiController.current = null;
      }
    }
  };
  useImperativeHandle(balance, () => () => { void submitAI('options', '/balance'); });
  if (!open && !full) return null;
  const hasMessages = turns.length > 0 || aiBusy || error;
  const panel = (
    <div className="editor-ai" data-field="ai">
      {full && <div className="chat-scope-preview">
        <LiveCardPreview card={state.card} savedCard={state.isNew ? undefined : state.baseline} dirty={isDraftDirty(state)} />
      </div>}
      {hasMessages && !collapsed && (
        <div className="ai-results" ref={transcript}>
          {turns.map(({ question: asked, result, applied, historical }, n) => {
            const latest = !historical && n === turns.length - 1 && !aiBusy;
            const stale = result.revision !== state.revision ||
              (result.before && canonical(result.before) !== canonical(state.card));
            return <article className="card-turn" key={n}>
              <strong className="ai-result-heading">You</strong>
              <p className="ai-question">{asked}</p>
              <strong className="ai-speaker">Kindred</strong>
              <KindredReply text={result.message} sources={result.sources} />
              {result.balanceHash && (state.card.tags?.balanced === result.balanceHash
                ? <p className="field-help">Marked as balanced for this version.</p>
                : !stale && <button className="text-button" onClick={() => onChange({
                  type: 'set', patch: { property: 'tags', value: { ...state.card.tags, balanced: result.balanceHash } },
                })}>Mark this draft as balanced</button>)}
              <SymbolChanges items={result.symbols} />
              <ScryfallSources sources={result.sources} />
              {!!result.documents.length && <p className="field-help">Read {result.documents.join(', ')}</p>}
              {applied ? (
                <p className="applied-message">
                  Applied to draft · {applied.fields}.{' '}
                  {latest && <button className="text-button" disabled={state.revision !== applied.revision}
                    onClick={() => onChange({ type: 'undo' })}>Undo this suggestion</button>}
                </p>
              ) : (
                <>
                  {latest && stale && !!result.options.length &&
                    <p className="conflict-message">This draft changed while reviewing suggestions. Ask again for the latest draft.</p>}
                  {result.options.map((option, i) => (
                    <div className="ai-option" key={i}>
                      <div className="option-title">
                        <strong>{option.label}</strong>
                        {result.before && option.after &&
                          <ProposalReview label="Preview" before={result.before} after={option.after} reason={option.reason}
                            apply={latest && !stale ? () => setTurns([...turns.slice(0, n), apply(turns[n], i, n)]) : undefined} />}
                      </div>
                      <KindredReply text={option.reason} />
                      {result.before && option.after
                        ? <SuggestionDiff before={result.before} after={option.after} />
                        : option.patches.map((patch, j) => (
                          <div className="ai-field-change" key={j}>
                            <span>{layout.faceLabel(patch.face ?? 0)} · {patch.property}</span>
                            <pre>{typeof patch.value === 'string' ? patch.value : (JSON.stringify(patch.value, null, 2) ?? '(removed)')}</pre>
                          </div>
                        ))}
                      {latest && <button className="small-button" disabled={stale}
                        onClick={() => setTurns([...turns.slice(0, n), apply(turns[n], i, n)])}>{result.options.length === 1 && option.after ? 'Apply to draft' : 'Use option ' + (i + 1)}</button>}
                    </div>
                  ))}
                </>
              )}
            </article>;
          })}
          {choiceError && <p role="alert">Draft updated. Could not record the choice in chat history.</p>}
          {(aiBusy || error) && <article className="card-turn">
            <strong className="ai-result-heading">You</strong>
            <p className="ai-question">{question}</p>
            {aiBusy ? <Thinking /> : <p role="alert">{error}</p>}
          </article>}
        </div>
      )}
      {aiBusy && <NextMessage />}
      <div className="ai-composer">
        <textarea
          aria-label="Ask AI to change this card"
          aria-keyshortcuts="Meta+J Control+J"
          onFocus={() => setCollapsed(false)}
          placeholder={`Ask about ${state.card.faces[0].name || 'this card'}…`}
          rows={1}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          title="⌘J focuses chat · Enter sends · ⌘/Ctrl + Enter adds a line"
          onKeyDown={event => composerKey(event, submitAI, setPrompt)}
        />
        {aiBusy ? (
          <button
            className="send-button"
            aria-label="Cancel AI request"
            onClick={() => {
              aiController.current?.abort();
              setPrompt(currentText => currentText || question);
              setAiBusy(false);
            }}
          >
            ×
          </button>
        ) : (<>
          <button aria-label="Edit draft with AI" className="ai-edit" title="Edit draft · apply small edits with Undo, review larger ones"
            disabled={!prompt.trim()} onClick={() => void submitAI('change')}><Zap size={16} /> Edit</button>
          <button
            className="send-button"
            title="Discuss or suggest options · Enter"
            aria-label="Send to AI"
            disabled={!prompt.trim()}
            onClick={() => void submitAI()}
          >
            <Send size={16} />
          </button>
        </>)}
      </div>
      <div className="ai-context">
        <span>Ask about {state.card.faces[0].name || 'this card'}</span>
        <ToolHelp editor />
        {!!turns.length && <CopyChat id={id} />}
        {!full && <ExpandChat label="Full screen card chat" open={() => { setCollapsed(false); setFull(true); }} />}
        {!!turns.length && !aiBusy && <button title="Start a fresh conversation for this card" onClick={() => {
          setId(crypto.randomUUID()); setChoiceError(false); setTurns([]); setError(''); setQuestion('');
        }}>New conversation</button>}
        {hasMessages && !full && <button aria-label={collapsed ? 'Show card conversation' : 'Hide card conversation'}
          onClick={() => setCollapsed(!collapsed)}>{collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>}
        <ModelPicker label="Editor model" value={model} onChange={setModel} />
      </div>
    </div>
  );
  return full ? <ChatScreen active={id} title={state.card.faces[0].name || 'This draft'} close={() => setFull(false)}>
    {panel}
  </ChatScreen> : panel;
}
