'use client';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { CircleHelp, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { cardHref, type ScryfallLookup } from '@kindred-paths/shared';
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
function references(text: string, sources?: ScryfallLookup[]) {
  return text.split(/(\{[0-9wubrgcxytqsepz/]{1,6}\}|\[(?:[a-z0-9]{7,8}|scryfall)\|[^\]\n]{1,120}\])/gi)
    .map((part, i) => {
      if (!(i % 2)) return part;
      if (part.startsWith('{')) return <ManaSymbol key={i} size="sm" symbol={part.slice(1, -1).toLowerCase()} />;
      const [id, label] = part.slice(1, -1).split('|');
      if (id.toLowerCase() === 'scryfall') {
        const match = sources?.flatMap(s => s.cards).find(card =>
          [card.name, ...card.name.split(' // ')].some(name => name.toLowerCase() === label.toLowerCase()));
        return <a key={i} href={match?.url ?? 'https://scryfall.com/search?q=' + encodeURIComponent('!"' + label + '"')}
          target="_blank" rel="noopener noreferrer" title={match ? 'View Scryfall source' : 'Search Scryfall'}>{label} ↗</a>;
      }
      // Older short references can be looked up by name. Current local IDs are eight characters.
      return <Link key={i} href={id.length === 8 ? cardHref(id.toLowerCase(), label) : '/search?q=' + encodeURIComponent(label)}>{label}</Link>;
    });
}

function inline(text: string, sources?: ScryfallLookup[]) {
  return text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g).map((part, i) => {
    if (!(i % 2)) return references(part, sources);
    if (part.startsWith('**')) return <strong key={i}>{references(part.slice(2, -2), sources)}</strong>;
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    return <em key={i}>{references(part.slice(1, -1), sources)}</em>;
  });
}

export function KindredReply({ text, sources }: { text: string; sources?: ScryfallLookup[] }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [], ordered = false;
  const flush = () => {
    if (!list.length) return;
    const List = ordered ? 'ol' : 'ul';
    blocks.push(<List key={blocks.length}>{list.map((line, i) => <li key={i}>{inline(line, sources)}</li>)}</List>);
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
      if (/^(-{3,}|_{3,})$/.test(line)) { blocks.push(<hr key={blocks.length} />); continue; }
      const heading = line.match(/^#{1,6}\s+(.+)/);
      blocks.push(heading ? <h4 key={blocks.length}>{inline(heading[1], sources)}</h4>
        : <p key={blocks.length}>{inline(line, sources)}</p>);
    }
  }
  flush();
  return <div className="kindred-reply">{blocks}</div>;
}

export function ScryfallSources({ sources }: { sources?: ScryfallLookup[] }) {
  return sources?.map(({ query, cards, total, error }, i) => (
    <details className="oracle-sources" key={i}>
      <summary>Scryfall · {error ? 'lookup failed' : total === 0 ? 'no matches' : `${cards.length === total ? total : `${cards.length} of ${total}`} ${total === 1 ? 'card' : 'cards'}`} · {query}</summary>
      {error && <p>{error}</p>}
      {cards.map(card => (
        <div key={card.url}>
          <a href={card.url} target="_blank" rel="noopener noreferrer">{card.name} ↗</a> · {card.rarity}
          <p>{references(card.oracle)}</p>
        </div>
      ))}
      <a href={'https://scryfall.com/search?q=' + encodeURIComponent(query)} target="_blank" rel="noopener noreferrer">Open search on Scryfall ↗</a>
    </details>
  ));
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
        <p>Use Copy ID on a saved chat and paste the reference here to include its recent messages.
          You can reference up to three chats. Each includes the last 12,000 characters.</p>
        <p>Live AI can search the collection, read individual cards, list set notes and read design documents. The scripted demo uses Harbor examples.</p>
        <h4>{editor ? 'This draft' : 'Selected cards'}</h4>
        {editor
          ? <p>Change applies small edits like a rename immediately with Undo. Review redesigns before applying. Options lets you choose. Ask a question for an explanation.
            Kindred sees the original and current draft and the last 12 exchanges for this card. Reopen a saved conversation from Chats.</p>
          : <p>Choose cards to allow edits or removal. Kindred can also propose new cards. Review and apply each proposal separately. Mention your search to use it as context.</p>}
        <p>Only Save writes to your collection.</p>
        <h4>Try asking</h4>
        <KindredReply text="Is this card balanced at {2}{W}? Show me a similar card in my collection and a printed example on [scryfall|Serra Angel]." />
        <p>Kindred can inspect set symbols and propose a new design, copy, removal or blank for each rarity.
          You review changes before they apply to the whole set.</p>
        <p>Live AI can send public search terms to Scryfall. Expand Scryfall under a reply to see the query and Oracle text it received. A link alone is a shortcut to search.</p>
        <p>Enter sends · ⌘/Ctrl + Enter or Shift + Enter adds a line</p>
      </div>
    </EditorDialog>}
  </>;
}
