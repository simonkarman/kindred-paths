import { useState } from 'react';
import { Check, Search } from 'lucide-react';
import { EditorDialog } from './dialog';
import { sections } from './text-codes';
import './text-code-help.css';

const fields = [
  ['Keywords and abilities', 'Kindred Paths joins adjacent keywords with commas. Use a separate ability for each paragraph.'],
  ['Reminders and flavor', 'Inline reminders follow the previous rule in italic parentheses. Card-type reminders have their own entry. Flavor adds its own divider and italics.'],
  ['Text boxes', 'Kindred Paths places the text for each layout. CardConjurer’s separate controls for box bounds, font size, reminder visibility and automatic italics, and extra nickname, power/toughness and date stamp boxes are in its standalone editor.'],
  ['Text avoidance', 'CardConjurer can wrap text around a custom rectangle or another text box. Linked areas follow the source, and negative insets expand the area. Its preview shows the selected box in cyan, the source in yellow and the avoided area in red.'],
];

export function TextCodeHelp({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState('Text');
  const [copied, setCopied] = useState('');
  const search = query.trim().toLowerCase();
  const matches = (title: string, row: string[]) => search
    ? [title, ...row].join(' ').toLowerCase().includes(search)
    : title === topic;
  const results = sections.map(({ title, rows }) => ({ title, rows: rows.filter(row => matches(title, row)) }));
  const hasCodes = results.some(section => section.rows.length);
  const notes = fields.filter(row => matches('Fields', row));
  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
    } catch { window.prompt('Copy this text code', code); }
  };
  return (
    <EditorDialog title="Text codes and symbols" onClose={onClose}>
      <div className="code-help">
        <label className="code-search">
          <Search size={16} />
          <input type="search" aria-label="Search text codes" placeholder="Search all codes and fields…"
            value={query} onChange={event => { setQuery(event.target.value); setCopied(''); }} />
        </label>
        <div className="code-topics" role="group" aria-label="Text help topics">
          {[...sections.map(s => s.title), 'Fields'].map(title => (
            <button key={title} aria-pressed={!search && title === topic}
              onClick={() => { setTopic(title); setQuery(''); setCopied(''); }}>{title}</button>
          ))}
        </div>
        <div className="code-results" key={search || topic}>
          {results.map(({ title, rows }) => rows.length > 0 && (
            <section key={title}>
              {search && <h3>{title}</h3>}
              {rows.map(([examples, description]) => (
                <div className="code-row" key={examples}>
                  <div>{examples.split(' ').map(code => (
                    <button key={code} aria-label={'Copy ' + code} title={'Copy ' + code}
                      onClick={() => void copy(code)}><code>{code}</code>{copied === code && <Check size={12} />}</button>
                  ))}</div>
                  <p>{description}</p>
                </div>
              ))}
            </section>
          ))}
          {notes.map(([title, text]) => <section key={title}><h3>{title}</h3><p>{text}</p></section>)}
          {!notes.length && !hasCodes && <p>No matches. Try “mana”, “line” or “italic”.</p>}
        </div>
        {hasCodes && <p role="status">{copied ? 'Copied ' + copied : 'Choose a code to copy it, then paste it into your text.'}</p>}
      </div>
    </EditorDialog>
  );
}
