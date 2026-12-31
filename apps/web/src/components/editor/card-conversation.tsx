'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronUp, ChevronDown, Send, Sparkles } from 'lucide-react';
import {
  Layout, changedProperties, updateDraft, type DraftCommand, type DraftSession, type EditorAIResult,
} from '@kindred-paths/shared';
import { KindredReply, ScryfallSources, ToolHelp, Thinking, composerKey } from '../kindred-reply';
import { ChatScreen, ExpandChat, NextMessage } from '../chat-screen';
import { ModelPicker } from '../model-picker';

type Turn = {
  question: string;
  result: EditorAIResult;
  applied?: { revision: number; fields: string; label: string };
};
// Owned by this browser page. Switching editor tabs keeps independent conversations.
export type CardThreads = Map<string, { turns: Turn[]; prompt: string; model?: string }>;

function context(turn: Turn) {
  const { question, result, applied } = turn;
  const options = result.options.map(option => option.label + ' — ' + option.reason);
  return { question, answer: [result.message, ...options].join('\n').slice(0, 12000),
    applied: applied && applied.label + ' · ' + applied.fields };
}

export function CardConversation({ state, activeFace, onChange, threads }: {
  state: DraftSession; activeFace: number; onChange: (command: DraftCommand) => void; threads: CardThreads;
}) {
  const { cid } = state.card;
  const layout = new Layout(state.card.layout);
  const [turns, setTurns] = useState<Turn[]>(() => threads.get(cid)?.turns ?? []);
  const [model, setModel] = useState<string | undefined>(() => threads.get(cid)?.model);
  const [prompt, setPrompt] = useState(() => threads.get(cid)?.prompt ?? '');
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<'change' | 'options'>('change');
  const [aiBusy, setAiBusy] = useState(false);
  const [error, setError] = useState('');
  const [full, setFull] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const aiController = useRef<AbortController | null>(null);
  const current = useRef(state);
  current.current = state;
  const transcript = useRef<HTMLDivElement>(null);
  useEffect(() => {
    threads.set(cid, { turns, model, prompt: prompt || (aiBusy ? question : '') });
  }, [threads, cid, turns, prompt, model, aiBusy, question]);
  useEffect(() => () => aiController.current?.abort(), []);
  useEffect(() => {
    const panel = transcript.current;
    if (!panel) return;
    const last = panel.lastElementChild;
    panel.scrollTop = last && last.clientHeight > panel.clientHeight
      ? panel.scrollHeight - last.clientHeight : panel.scrollHeight;
  }, [turns, aiBusy, collapsed, full]);

  const apply = (turn: Turn, index: number) => {
    const draft = current.current;
    if (draft.revision !== turn.result.revision) return turn;
    const option = turn.result.options[index];
    const command = { type: 'patch' as const, patches: option.patches };
    const next = updateDraft(draft, command);
    onChange(command);
    return { ...turn, applied: { revision: next.revision, label: option.label,
      fields: changedProperties(draft.card, next.card).join(', ') } };
  };

  const submitAI = async () => {
    if (!prompt.trim() || aiController.current) return;
    const controller = new AbortController();
    aiController.current = controller;
    setCollapsed(false);
    setQuestion(prompt);
    setPrompt('');
    setAiBusy(true);
    setError('');
    try {
      const response = await fetch('/api/editor/ai', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({
          card: state.card, baseline: state.baseline, isNew: state.isNew, revision: state.revision,
          face: activeFace, model, mode, prompt, history: turns.slice(-12).map(context),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (controller.signal.aborted) return;
      const turn: Turn = { question: prompt, result };
      const answer = mode === 'change' && result.options.length === 1 ? apply(turn, 0) : turn;
      setTurns(old => [...old, answer]);
    } catch (e) {
      if (!controller.signal.aborted) {
        setError((e as Error).message);
        setPrompt(text => text || prompt);
      }
    } finally {
      if (aiController.current === controller) {
        setAiBusy(false);
        aiController.current = null;
      }
    }
  };
  const hasMessages = turns.length > 0 || aiBusy || error;
  const panel = (
    <div className="editor-ai" data-field="ai">
      {hasMessages && !collapsed && (
        <div className="ai-results" ref={transcript}>
          {turns.map(({ question: asked, result, applied }, n) => {
            const latest = n === turns.length - 1 && !aiBusy;
            const stale = result.revision !== state.revision;
            return <article className="card-turn" key={n}>
              <strong className="ai-result-heading">You</strong>
              <p className="ai-question">{asked}</p>
              <strong className="ai-speaker">Kindred</strong>
              <KindredReply text={result.message} sources={result.sources} />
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
                      <strong>{option.label}</strong>
                      <KindredReply text={option.reason} />
                      {option.patches.map((patch, j) => (
                        <div className="ai-field-change" key={j}>
                          <span>{layout.faceLabel(patch.face ?? 0)} · {patch.property}</span>
                          <pre>{typeof patch.value === 'string' ? patch.value : (JSON.stringify(patch.value, null, 2) ?? '(removed)')}</pre>
                        </div>
                      ))}
                      {latest && <button className="small-button" disabled={stale}
                        onClick={() => setTurns([...turns.slice(0, n), apply(turns[n], i)])}>Use option {i + 1}</button>}
                    </div>
                  ))}
                </>
              )}
            </article>;
          })}
          {(aiBusy || error) && <article className="card-turn">
            <strong className="ai-result-heading">You</strong>
            <p className="ai-question">{question}</p>
            {aiBusy ? <Thinking /> : <p role="alert">{error}</p>}
          </article>}
        </div>
      )}
      <div className="ai-context">
        <span>
          <Sparkles size={12} /> This card · current draft ·{' '}
          {layout.isDualRenderLayout() ? 'both faces' : layout.id === 'adventure' ? 'main + adventure' : 'one face'}
        </span>
        <ToolHelp editor />
        {!full && <ExpandChat label="Full screen card chat" open={() => { setCollapsed(false); setFull(true); }} />}
        {!!turns.length && !aiBusy && <button title="Start a fresh conversation for this card" onClick={() => {
          setTurns([]); setError(''); setQuestion('');
        }}>New conversation</button>}
        {hasMessages && !full && <button aria-label={collapsed ? 'Show card conversation' : 'Hide card conversation'}
          onClick={() => setCollapsed(!collapsed)}>{collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>}
        <ModelPicker label="Editor model" value={model} onChange={setModel} />
      </div>
      {aiBusy && <NextMessage />}
      <div className="ai-composer">
        <textarea
          aria-label="Ask AI to change this card"
          placeholder="Ask Kindred to refine this card…"
          rows={1}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          title="Enter sends · ⌘/Ctrl + Enter adds a line"
          onKeyDown={event => composerKey(event, submitAI, setPrompt)}
        />
        <select
          aria-label="AI request mode"
          value={mode}
          onChange={(e) => setMode(e.target.value as typeof mode)}
        >
          <option value="change">Change</option>
          <option value="options">Options</option>
        </select>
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
        ) : (
          <button
            className="send-button"
            aria-label="Send to AI"
            disabled={!prompt.trim()}
            onClick={() => void submitAI()}
          >
            <Send size={16} />
          </button>
        )}
      </div>
    </div>
  );
  return full ? <ChatScreen title={state.card.faces[0].name || 'This draft'} close={() => setFull(false)}>
    {panel}
  </ChatScreen> : panel;
}
