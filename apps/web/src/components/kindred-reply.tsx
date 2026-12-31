'use client';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { CircleHelp, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { ManaSymbol } from './mana-cost';
import { EditorDialog } from './editor/dialog';

export function composerKey(event: KeyboardEvent<HTMLTextAreaElement>, submit: () => void, change: (text: string) => void) {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.shiftKey) return;
  event.preventDefault();
  if (event.metaKey || event.ctrlKey) {
    const field = event.currentTarget;
    field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end');
    change(field.value);
  } else if (!event.repeat) submit();
}

// Render only known tokens. Model text never supplies HTML or a link destination.
function references(text: string) {
  return text.split(/(\{[0-9wubrgcxytqsepz/]{1,6}\}|\[(?:[a-z0-9]{7,8}|scryfall)\|[^\]\n]{1,120}\])/gi)
    .map((part, i) => {
      if (!(i % 2)) return part;
      if (part.startsWith('{')) return <ManaSymbol key={i} size="sm" symbol={part.slice(1, -1).toLowerCase()} />;
      const [id, label] = part.slice(1, -1).split('|');
      if (id.toLowerCase() === 'scryfall') return (
        <a key={i} href={'https://scryfall.com/search?q=' + encodeURIComponent('!"' + label + '"')}
          target="_blank" rel="noopener noreferrer" title="Look up on Scryfall">{label} ↗</a>
      );
      // Older short references can be looked up by name. Current local IDs are eight characters.
      return <Link key={i} href={id.length === 8 ? '/card/' + id.toLowerCase() : '/search?q=' + encodeURIComponent(label)}>{label}</Link>;
    });
}

function inline(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g).map((part, i) => {
    if (!(i % 2)) return references(part);
    if (part.startsWith('**')) return <strong key={i}>{references(part.slice(2, -2))}</strong>;
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    return <em key={i}>{references(part.slice(1, -1))}</em>;
  });
}

export function KindredReply({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [], ordered = false;
  const flush = () => {
    if (!list.length) return;
    const List = ordered ? 'ol' : 'ul';
    blocks.push(<List key={blocks.length}>{list.map((line, i) => <li key={i}>{inline(line)}</li>)}</List>);
    list = [];
  };
  for (const raw of text.replace(/ +[-•] +(?=\*\*)/g, '\n- ').split('\n')) {
    const line = raw.trim();
    const item = line.match(/^([-*•]|\d+[.)])\s+(.+)/);
    if (item) {
      const numbered = /^\d/.test(item[1]);
      if (ordered !== numbered) flush();
      ordered = numbered;
      list.push(item[2]);
    } else {
      flush();
      if (!line) continue;
      const heading = line.match(/^#{1,6}\s+(.+)/);
      blocks.push(heading ? <h4 key={blocks.length}>{inline(heading[1])}</h4>
        : <p key={blocks.length}>{inline(line)}</p>);
    }
  }
  flush();
  return <div className="kindred-reply">{blocks}</div>;
}

export function Thinking() {
  return <div className="kindred-thinking" role="status"><LoaderCircle className="animate-spin" size={14} />Kindred is thinking…</div>;
}

export function ToolHelp({ editor = false }: { editor?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="kindred-help" aria-label={editor ? 'Editor AI tools' : 'Chat tools'}
      title="What can Kindred do?" onClick={() => setOpen(true)}><CircleHelp size={15} /></button>
    {open && <EditorDialog title="What can Kindred do?" onClose={() => setOpen(false)}>
      <div className="kindred-reply">
        <h4>Research</h4>
        <p>Live AI can search the collection, read individual cards, list set notes and read design documents. The scripted demo uses Harbor examples.</p>
        <h4>{editor ? 'This draft' : 'Selected cards'}</h4>
        {editor
          ? <p>Change applies a single valid edit to this draft. Options lets you choose. Ask a question for an explanation. This panel keeps only the last exchange.</p>
          : <p>Choose cards to allow edits or removal. Kindred can also propose new cards. Review and apply each proposal separately. Mention your search to use it as context.</p>}
        <p>Only Save writes to your collection.</p>
        <h4>Try asking</h4>
        <KindredReply text="Is this card balanced at {2}{W}? Show me a similar card in my collection and a printed example on [scryfall|Serra Angel]." />
        <p>Local links open a card. Scryfall links open an external lookup. Kindred cannot check those results.</p>
        <p>Enter sends · ⌘/Ctrl + Enter or Shift + Enter adds a line</p>
      </div>
    </EditorDialog>}
  </>;
}
