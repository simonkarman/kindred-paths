import { useState } from 'react';
import { Check, Search } from 'lucide-react';
import { EditorDialog } from './dialog';
import './text-code-help.css';

// CardConjurer creator/index.html, Text Code / Mana Symbol Code Reference.
// Use real values in parameterized codes so each button copies a working example.
type Section = { title: string; rows: [string, string][] };
const sections: Section[] = [
  { title: 'Text', rows: [
    ['{nbsp}', 'Keep a word and a symbol together with a nonbreaking space, as in Pay{nbsp}{2}.'],
    ['{lns}', 'Start a new line without extra paragraph spacing.'],
    ['~', 'Use this face’s name up to the first comma.'],
    ['{cardname}', 'Use the full card title from the frame.'],
    ['{-}', 'Insert an em dash (—).'],
    ['{i} {/i}', 'Start and end italics.'],
    ['{bold} {/bold}', 'Start and end bold text.'],
    ['{bullet}', 'Insert a bullet (•).'],
    ['{indent} {/indent}', 'Indent wrapped lines to the current position, then reset the indent.'],
    ['{divider}', 'Start a new line with a dividing bar.'],
    ['{flavor}', 'Add a bar and switch to italic flavor text. The Flavor field does this for you.'],
    ['{oldflavor}', 'Add space and italics without a dividing bar.'],
    ['{roll1–9}', 'Bold a dice roll range. Repeated roll rows get alternating shading.'],
    ['{ruby:森:もり}', 'Place an annotation above the base text, as in furigana or pinyin. Adjust font size manually.'],
  ] },
  { title: 'Symbols', rows: [
    ['{w} {u} {b} {r} {g}', 'White, blue, black, red and green mana. Hybrid and Phyrexian combinations use these five colors.'],
    ['{0} {1} {2} {20}', 'Generic mana. Use any integer from 0 to 20.'],
    ['{x} {y} {z}', 'Variable mana costs.'],
    ['{c} {s} {e}', 'Colorless mana, snow mana and energy.'],
    ['{wu} {wb} {ub} {2w} {2u}', 'Hybrid mana. Combine two colors or a 2 and a color. Slashes also work, as in {W/U}.'],
    ['{pw} {pu} {pb} {pr} {pg}', 'Phyrexian mana.'],
    ['{wup} {wbp} {ubp}', 'Hybrid Phyrexian mana. Add p after the color pair.'],
    ['{t} {untap}', 'Tap and untap.'],
    ['{oldtap} {originaltap}', 'Older tap symbols.'],
    ['{+1} {+0} {-2}', 'Loyalty icons. Use a signed number from −12 to +9.'],
    ['{planeswalker}', 'Planeswalker symbol.'],
    ['{chaos}', 'Planechase chaos symbol.'],
    ['{p}', 'Bloomburrow pawprint.'],
  ] },
  { title: 'Layout', rows: [
    ['{left} {center} {right}', 'Align text to the left, center or right.'],
    ['{justify-left} {justify-center} {justify-right}', 'Set justification to the left, center or right.'],
    ['{permashift12,6}', 'Move the text 12 pixels right and 6 down. Use negative values for left or up. Best for large shifts.'],
    ['{up6} {down6}', 'Move up or down by the given number of pixels.'],
    ['{left6} {right6}', 'Move left or right by the given number of pixels.'],
  ] },
  { title: 'Style', rows: [
    ['{fontsize9pt}', 'Set an absolute font size in points.'],
    ['{fontsize-12} {fontsize6}', 'Shrink by 12 pixels or grow by 6 pixels.'],
    ['{kerning2}', 'Change the spacing between letters.'],
    ['{fontcolor#00FF00}', 'Set the text color. All color codes accept a name like green, a hex value or rgb(0,255,0).'],
    ['{shadow3} {shadow0}', 'Set the shadow distance. Zero removes the shadow.'],
    ['{shadowcolorblack}', 'Set the shadow color.'],
    ['{outline2} {outline0}', 'Set the outline width. Zero removes the outline.'],
    ['{outlinecolorblue}', 'Set the outline color.'],
  ] },
];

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
