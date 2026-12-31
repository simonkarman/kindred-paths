'use client';
import { useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Copy, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import './tour.css';

type Step = { title: string; text: string; tip: string; links?: [string, string][]; prompt?: string };
const search: [string, string] = ['All cards', '/search'];
const steps: Step[] = [
  {
    title: 'Explore Harbor',
    text: 'Eight sample cards live in a separate collection. Click an image to open its editor. Click the logo for the gallery. Flip Tide Reader to meet Harbor Leviathan.',
    tip: 'You can edit, save and revert these examples. Your real collection stays separate. Use the menu above to jump ahead.',
    links: [['Set directory', '/sets'], search, ['Tide Reader', '/card/demo0002']],
  },
  {
    title: 'Find a face',
    text: 'Try a filter below. Search matches individual faces, so a back name opens the matching side. Switch between the gallery and index or sort by name.',
    tip: 'Use ⌘F to focus search. Combine set:har with t:creature, c:u, mv:3 or rules:draw. Try is!:art to spot missing art.',
    links: [['Harbor Leviathan', '/search?q=Harbor%20Leviathan'], ['Blue creatures', '/search?q=c%3Au%20t%3Acreature'],
      ['With art', '/search?q=is%3Aart'], ['Missing art', '/search?q=is!%3Aart'], search],
  },
  {
    title: 'Edit both faces',
    text: 'Open Tide Reader from the gallery or index. Switch to Back, change the name and watch the live preview. Try Inspect, pause Live, then Refresh.',
    tip: 'Open another card to make a tab. Use the panel icon to hide the editor and return to it later. Drafts persist automatically. Save writes both faces to the collection.',
    links: [search, ['Transform', '/search?q=layout%3Atransform'], ['Modal', '/search?q=layout%3Amodal'], ['Adventure', '/search?q=layout%3Aadventure']],
  },
  {
    title: 'Shape the card',
    text: 'Click the mana symbols or type line. Try a new cost, subtype, rarity or power and toughness. Add an ability, keyword or flavor text. The menu beside a rule moves, inserts or removes it.',
    tip: 'Details holds tags, collector number, artwork reference, art focus, rules size and raw card data. Use {nbsp} to keep words together. The art field takes an existing file reference.',
    links: [search],
  },
  {
    title: 'Work with drafts',
    text: 'Press ⌘K inside the editor. Search for clone, layout, revert or compare. Try ⌘Z and ⇧⌘Z. Use the arrow beside one edited field to revert just that field.',
    tip: 'Create starts a blank card. Clone starts a copy. Invalid drafts stay editable while Save is blocked. Closing a dirty editor lets you keep editing, discard or save.',
    links: [search],
  },
  {
    title: 'Ask about one card',
    text: 'In an editor, switch Change to Options at the bottom. Paste the prompt, then press Enter. Use ⌘Enter for a new line. Pick a name and undo the suggestion. These replies stay in this editor.',
    tip: 'Expand to full screen. Ask what changed since the draft started. Switching cards keeps this thread until you reload. Only Save writes the card.',
    prompt: 'Suggest two short nautical names for the current face. Change only the name.',
    links: [search],
  },
  {
    title: 'Start a chat',
    text: 'Hide the editor, click New chat and tick Beacon Keeper. Send the prompt below. Only selected main cards are eligible for edits. Choose Change cards to revise the selection later.',
    tip: 'Click the chat title to rename it. Open a second conversation or close the first one and reopen it from Chats. The conversation, selection and unfinished prompt persist.',
    prompt: 'Rename this card to evoke a lighthouse at dawn. Only change the name.',
    links: [search],
  },
  {
    title: 'Review a proposal',
    text: 'Click Review to compare the original data and proposed render. Close the dialog. Try Apply to draft, then Open editor and Undo. Keep unchanged dismisses a proposal.',
    tip: 'Chat starts from saved cards. Turn on Use current drafts for a follow-up when you have unsaved edits. A conflict asks you to resolve competing changes first.',
  },
  {
    title: 'Research and create',
    text: 'Select two cards in a chat. Try the prompt below to see the set notes and card previews. Then send “Create a card” to review a new instant. Try “Remove this card” with just one selected.',
    tip: 'Live AI can search the collection and read design notes. Sample mode uses the Harbor notes and fixed examples. New cards and removals also go through review.',
    prompt: 'Read the Harbor notes and show a preview of each selected card.',
    links: [search],
  },
  {
    title: 'Save and restore',
    text: 'Rename a sample card and press ⌘S. Open Recent changes to see the difference from the demo Git snapshot. Revert to HEAD loads the original into a draft. Save again to restore the file.',
    tip: 'Details also offers soft deletion and restoration. For outside edits, use Commands → Compare or reload saved version to review both versions before choosing.',
    links: [search],
  },
  {
    title: 'Try the tools',
    text: 'The standalone editor keeps separate tabs in this browser session. In the renderer lab, type into either face, reset the example or open Renderer diagnostics to test a JSON snapshot.',
    tip: 'The lab never saves cards. Saved renders and static exports use pinned Chromium. Your open cards and chats stay available.',
    links: [['Standalone editor', '/editor'], ['Renderer lab', '/renderer-lab'], search],
  },
  {
    title: 'Run it locally',
    text: 'From the repository, run npm run demo for scripted replies or npm run demo:live for Anthropic. Use port 4210 for samples or 4211 for live AI. Each keeps separate files and chats.',
    tip: 'npm run dev opens your real collection on port 3000. AI reads ANTHROPIC_API_KEY on startup. Restart after changing the key. Live requests use API credits and can include cards and set notes.',
    links: [search],
  },
];

export function Tour({ sample, configured }: { sample: boolean; configured: boolean }) {
  const [index, setIndex] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [copied, setCopied] = useState('');
  const step = steps[index];
  const move = (i: number) => { setIndex(i); setCopied(''); };
  return <main className={`tour ${hidden ? 'tour-hidden' : ''}`}>
    <aside className="tour-guide" aria-label="Tour guide">
      <header>
        <span>Kindred Paths &nbsp; / &nbsp; V2</span>
        <button aria-label={hidden ? 'Show guide' : 'Hide guide'} onClick={() => setHidden(!hidden)}>
          {hidden ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
      </header>
      {!hidden && <>
        <div className="tour-mode">{sample ? 'Scripted replies · no API calls' : configured ? 'Live AI · uses API credits' : 'Live AI · key missing'}</div>
        <select aria-label="Tour chapter" value={index} onChange={e => move(Number(e.target.value))}>
          {steps.map((s, i) => <option key={s.title} value={i}>{String(i + 1).padStart(2, '0')} / {s.title}</option>)}
        </select>
        <progress value={index + 1} max={steps.length} aria-label="Tour progress" />
        <section key={index} aria-live="polite">
          <h1>{step.title}</h1>
          <p>{step.text}</p>
          {(index === 5 || index === 6) && <p className="tour-tip">{sample
            ? 'Sample replies are scripted. For a model picker, use npm run demo:live.'
            : 'Choose the next model even while waiting for a reply. Try asking Kindred to check a printed example on Scryfall and expand the source under its answer. Each send may cost credits.'}</p>}
          {step.links && <nav>{step.links.map(([label, url]) =>
            <a key={url} target="harbor" href={url}>{label}<ArrowUpRight size={14} /></a>)}</nav>}
          {step.prompt && <div className="tour-prompt">
            <p>{step.prompt}</p>
            <button onClick={async () => {
              try { await navigator.clipboard.writeText(step.prompt!); setCopied('Copied'); }
              catch { setCopied('Select the prompt above to copy'); }
            }}><Copy size={13} />{copied || 'Copy prompt'}</button>
          </div>}
          <p className="tour-tip">{step.tip}</p>
        </section>
        <footer>
          <button disabled={!index} aria-label="Previous chapter" onClick={() => move(index - 1)}><ArrowLeft size={16} /></button>
          <span>{index + 1} / {steps.length}</span>
          <button onClick={() => move((index + 1) % steps.length)}>
            {index === steps.length - 1 ? 'Start over' : 'Next'} <ArrowRight size={16} />
          </button>
        </footer>
      </>}
    </aside>
    <iframe name="harbor" src="/search" title="Interactive Harbor collection" />
  </main>;
}
