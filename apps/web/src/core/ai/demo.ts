import type { SerializedCard } from '@kindred-paths/shared';
import type { AIProvider } from './provider';
import { readDesignDocument } from './provider';

// Only the explicitly selected sample server injects this provider. The normal AI
// paths still validate all changes, enforce scope and require an explicit save.
export const sampleProvider: AIProvider = async ({ prompt, documents }) => {
  const request = JSON.parse(prompt);
  const names = ['First Light Sentinel', 'Beacon of the Shoals', 'Harbor Lookout'];
  if (/\bredesign\b/i.test(request.prompt)) {
    const redesign = (card: SerializedCard, index = 0) => {
      const after = structuredClone(card);
      const face = after.faces[request.face ?? 0];
      const name = ['Harbor Warden', 'Watchful Tidecaller', 'Sheltering Gull'][index] ?? 'Harbor Guard ' + (index + 1);
      face.name = face.name === name ? names[0] : name;
      after.rarity = card.rarity === 'rare' ? 'uncommon' : 'rare';
      if (face.pt && typeof face.pt.toughness === 'number') face.pt.toughness += 1;
      return after;
    };
    const reason = 'A new name and rarity for a more defensive role in Harbor.';
    if (request.card) return {
      message: 'Sample response · Review the redesign before applying it.',
      options: [{ label: 'Protect the harbor', reason, card: redesign(request.card) }],
    };
    if (request.mainCards.length) return {
      blocks: [{ type: 'text', text: 'Sample response · Review each redesign separately.' }],
      actions: request.mainCards.map(({ card }: { card: SerializedCard }, i: number) =>
        ({ type: 'edit', cid: card.cid, card: redesign(card, i), reason })),
    };
  }
  if (request.card) {
    const face = request.face;
    return {
      message: 'Sample response · Try a name from the Harbor set.',
      options: names.filter(name => name !== request.card.faces[face].name)
        .slice(0, request.mode === 'options' ? 2 : 1)
        .map(name => ({
          label: name, reason: 'A short nautical title.',
          patches: [{ property: 'name', face, value: name }],
        })),
    };
  }
  const main: SerializedCard[] = request.mainCards.map(({ card }: { card: SerializedCard }) => card);
  const reply = (text: string) => ({ type: 'text', text: 'Sample response · ' + text });
  if (/\b(create|design a new)\b/i.test(request.prompt)) {
    return {
      blocks: [reply('A cheap instant for the Harbor set. Review it before adding it to your drafts.')],
      actions: [{ type: 'create', reason: 'A small reward for waiting until the tide turns.', card: {
        layout: 'normal', rarity: 'common', collectorNumber: 9, tags: { set: 'har', status: 'concept' },
        faces: [{ name: 'Sail by Starlight', types: ['instant'], manaCost: { blue: 1 },
          rules: [{ variant: 'ability', content: 'Scry 1, then draw a card.' }] }],
      } }],
    };
  }
  if (/\b(notes|compare|preview)\b/i.test(request.prompt)) {
    const path = 'har/harbor.md';
    const notes = await readDesignDocument(path);
    documents.push(path);
    return {
      blocks: [reply(notes.replace(/^# Harbor\s*/, '')), ...main.map(card => ({ type: 'card_preview', cid: card.cid }))],
      actions: [],
    };
  }
  if (!main.length) return {
    blocks: [reply('Select a card to try a rename, or ask me to create a card.')], actions: [],
  };
  const remove = /^(remove|delete)\b/i.test(request.prompt.trim());
  return {
    blocks: [reply(remove ? 'Review the proposed removal.' : 'Review each proposed name separately.')],
    actions: main.filter(card => !card.tags?.deleted).map((card, i) => {
      if (remove) return { type: 'delete', cid: card.cid, reason: 'Soft-delete this demo card.' };
      const options = names.filter(name => name !== card.faces[0].name);
      return {
        type: 'edit', cid: card.cid, reason: 'A lighthouse name that fits the Harbor theme.',
        patches: [{ property: 'name', face: 0, value: options[i % options.length] }],
      };
    }),
  };
};

export const demoProvider = () => process.env.KP_DEMO === 'sample' ? sampleProvider : undefined;
