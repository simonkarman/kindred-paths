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
    links: [['Set directory', '/sets'], search, ['Tide Reader', '/card/demo0002/tide-reader']],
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
    text: 'Open Tide Reader from the gallery or index. Press ⌘I to switch sides. Edit the back and watch the live preview. Press ⌘K and type “enlarge” for a closer look.',
    tip: 'Copy the ID or card link beside the save status. Slide the editor away with the panel icon. Choose a thumbnail on the right to return. Close all beside the tabs keeps unsaved work in Drafts.',
    links: [search, ['Transform', '/search?q=layout%3Atransform'], ['Modal', '/search?q=layout%3Amodal'], ['Adventure', '/search?q=layout%3Aadventure']],
  },
  {
    title: 'Shape the card',
    text: 'Click the mana symbols or type line. Try a new cost, subtype, rarity or power and toughness. Add an ability, keyword or flavor text. Drag the grip to move a rule or focus it and press ↑ or ↓.',
    tip: 'Open Details → Browse to search the artwork. Use Adjust framing to zoom, shift, or rotate the image on this face. Reset framing returns to the original fit.',
    links: [search],
  },
  {
    title: 'Work with drafts',
    text: 'Press ⌘K inside the editor. Search for clone, layout, revert or compare. Try ⌘Z and ⇧⌘Z. Use the arrow beside one edited field to revert just that field.',
    tip: 'Try Create → Transform → Next. Choose Equipment for the front and Human for the back. Create draft opens the editor. Only Save writes the card.',
    links: [search],
  },
  {
    title: 'Ask about one card',
    text: 'Press ⌘J to focus card chat. Switch Change to Options at the bottom. Paste the prompt, then press Enter. Use ⌘Enter for a new line. Pick a name and undo the suggestion. Open Chats to find the conversation.',
    tip: 'Expand to full screen. Ask what changed since the draft started. To resume after reload, open Chats → Card → Continue in editor. Only Save writes the card.',
    prompt: 'Suggest two short nautical names for the current face. Change only the name.',
    links: [search],
  },
  {
    title: 'Preview a redesign',
    text: 'Open Beacon Keeper and use Change. Send the prompt below. Choose Preview to see the proposed render beside each changed field. Use Back to chat to leave your draft alone, or apply and undo the redesign.',
    tip: 'A single rename in Change mode applies immediately and has Undo. Redesigns wait for your review. Save remains separate.',
    prompt: 'Redesign this card as a more defensive creature. Give it a new name, change its rarity and increase its toughness by one.',
    links: [search],
  },
  {
    title: 'Start a chat',
    text: 'Click Select in the gallery and tick Beacon Keeper. Choose Start chat, then send the prompt below. Use Change cards to revise the selection.',
    tip: 'You can also start a New Chat from the gallery. It appears in Chats and the left sidebar after your first message.',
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
    text: 'Select two cards and click Start chat. Try the prompt below to see the set notes and card previews. Then send “Create a card” to review a new instant. Try “Remove this card” with just one selected.',
    tip: 'Live AI can search the collection and read design notes. Sample mode uses the Harbor notes and fixed examples. New cards and removals also go through review.',
    prompt: 'Read the Harbor notes and show a preview of each selected card.',
    links: [search],
  },
  {
    title: 'Save and restore',
    text: 'Rename a sample card and press ⌘S. Open Recent changes and click the card name to see changed JSON values. Revert to HEAD loads the original into a draft. Save again to restore the file.',
    tip: 'Choose one file, several, or Select all. Demos commit locally. A collection with an upstream offers Commit and push. A clean collection shows No changes.',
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
