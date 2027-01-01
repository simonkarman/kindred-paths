import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Card, type SerializedCard } from '@kindred-paths/shared';
import { readVersionedCard, saveCard } from '../../collection/mutations';
import { requestEditorAI } from '../../ai/editor';
import { listModels } from '../../ai/models';
import { anthropicProvider } from '../../ai/provider';
import { contentVersion, withOperationLock } from '../../storage';
let fixture: string, card: SerializedCard;
before(async () => {
  fixture = await mkdtemp(join(tmpdir(), 'kp-editor-core-'));
  process.env.KP_COLLECTION_PATH = fixture;
  process.env.KP_CACHE_DIR = join(fixture, 'cache');
  await mkdir(join(fixture, 'cards'));
  card = Card.new('normal').toJson();
  card.faces[0].name = 'Research Sentinel';
});
after(async () => {
  await rm(fixture, { recursive: true, force: true });
});
test('create-only saves reject duplicate identities, preserve on-disk format, and detect external edits', async () => {
  const saved = await saveCard({ card, expectedVersion: null });
  assert.equal(saved.card.cid, card.cid);
  await assert.rejects(saveCard({ card, expectedVersion: null }), /changed on disk/);
  const [file] = await readdir(join(fixture, 'cards')),
    path = join(fixture, 'cards', file);
  const json = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(json.cid, undefined);
  json.faces[0].name = 'External Sentinel';
  await writeFile(path, JSON.stringify(json));
  await assert.rejects(saveCard({ card, expectedVersion: saved.version }), /changed on disk/);
  assert.equal((await readVersionedCard(card.cid))?.card.faces[0].name, 'External Sentinel');
});
test('parallel application writers cannot overwrite the same version', async () => {
  const current = (await readVersionedCard(card.cid))!;
  const results = await Promise.allSettled(
    ['First Sentinel', 'Second Sentinel'].map((name) =>
      saveCard({
        card: { ...current.card, faces: [{ ...current.card.faces[0], name }] },
        expectedVersion: current.version,
      }),
    ),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
});
test('AI text options are narrow validated patches, transient, and carry the captured revision', async () => {
  const beforeFiles = await readdir(fixture);
  const result = await requestEditorAI(
    { card, face: 0, revision: 7, mode: 'options', prompt: 'Suggest a name' },
    async () => ({
      message: 'Two names',
      options: ['Aether Sentinel', 'Ledger Sentinel'].map((label) => ({
        label,
        reason: 'Fits the theme',
        patches: [{ property: 'name', value: label }],
      })),
    }),
  );
  assert.equal(result.revision, 7);
  assert.equal(result.options.length, 2);
  assert.equal(result.options[0].patches.length, 1);
  assert.deepEqual(await readdir(fixture), beforeFiles);
});
test('AI rejects invalid patches, retries correction, and never persists a result', async () => {
  let attempts = 0;
  const result = await requestEditorAI(
    { card, face: 0, revision: 0, mode: 'change', prompt: 'Rename' },
    async (input) => {
      attempts += 1;
      if (attempts === 2) assert.match(input.prompt, /Previous result was invalid/);
      return {
        message: 'Name',
        options: [
          {
            label: 'Name',
            reason: '',
            patches: [{ property: 'name', value: attempts === 1 ? '' : 'Corrected Sentinel' }],
          },
        ],
      };
    },
  );
  assert.equal(attempts, 2);
  assert.equal(result.options[0].patches[0].value, 'Corrected Sentinel');
  await assert.rejects(
    requestEditorAI({ card, face: 0, revision: 0, mode: 'change', prompt: 'Bad' }, async () => ({
      message: '',
      options: [{ label: 'Bad', reason: '', patches: [{ property: 'cid', value: 'abcdefgh' }] }],
    })),
    /did not pass card validation/,
  );
});
test('an abandoned application lock is recovered without blocking later saves', async () => {
  const dir = join(fixture, 'cache', 'locks');
  await mkdir(dir, { recursive: true });
  const key = 'dead-owner-test';
  await writeFile(join(dir, `${contentVersion(key)}.lock`), '2147483647');
  assert.equal(await withOperationLock(key, async () => 'recovered'), 'recovered');
});
test('production AI adapter researches cards and set documents through read tools', async () => {
  await mkdir(join(fixture, 'design', 'TST'), { recursive: true });
  await writeFile(join(fixture, 'design', 'TST', 'notes.md'), 'The set uses ledger imagery.');
  const fetchBefore = globalThis.fetch,
    keyBefore = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'test-only';
  let round = 0;
  const documents: string[] = [];
  globalThis.fetch = async (_url, init) => {
    const request = JSON.parse(String(init?.body));
    round += 1;
    assert.equal((init?.headers as Record<string, string>)['x-api-key'], 'test-only');
    if (round === 1)
      return Response.json({
        content: [{ type: 'tool_use', id: 'read-1', name: 'search_cards', input: { query: '' } }],
      });
    if (round === 2) {
      assert.match(JSON.stringify(request.messages.at(-1)), /Sentinel/);
      return Response.json({
        content: [
          { type: 'tool_use', id: 'read-2', name: 'read_set_document', input: { path: 'TST/notes.md' } },
        ],
      });
    }
    assert.match(JSON.stringify(request.messages.at(-1)), /ledger imagery/);
    return Response.json({
      content: [{ type: 'text', text: '{"message":"Research complete","options":[]}' }],
    });
  };
  try {
    assert.deepEqual(await anthropicProvider({ system: 'Read only', prompt: 'Compare cards', documents }), {
      message: 'Research complete',
      options: [],
    });
    assert.deepEqual(documents, ['TST/notes.md']);
    assert.equal(round, 3);
  } finally {
    globalThis.fetch = fetchBefore;
    if (keyBefore === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = keyBefore;
  }
});

test('AI billing failures identify the next step without storing raw provider errors', async () => {
  const previous = globalThis.fetch, original = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'test-only';
  try {
    globalThis.fetch = async () => Response.json({
      error: { message: 'Your credit balance is too low. Private details.' },
    }, { status: 400 });
    await assert.rejects(anthropicProvider({ system: '', prompt: '', documents: [] }), (error: Error) => {
      assert.match(error.message, /API credits/);
      assert.doesNotMatch(error.message, /Private details/);
      return true;
    });
  } finally {
    globalThis.fetch = previous;
    if (original === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = original;
  }
});

test('the picker lists supported account models and editor requests honor the selected ID', async () => {
  const previous = globalThis.fetch, original = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'test-only';
  const model = 'claude-opus-5-6';
  try {
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('/v1/models')) return Response.json({ data: [
        { id: model, display_name: 'Claude Opus 5.6' },
        { id: 'invalid ID', display_name: 'Claude Haiku' },
      ] });
      assert.equal(JSON.parse(String(init?.body)).model, model);
      return Response.json({ content: [{ type: 'text', text: '{"message":"Looks good.","options":[]}' }] });
    };
    assert.deepEqual((await listModels()).choices, [{ id: model, label: 'Opus 5.6' }]);
    const result = await requestEditorAI({ card, face: 0, mode: 'change', prompt: 'Check the name', model, revision: 0 });
    assert.equal(result.message, 'Looks good.');
    globalThis.fetch = async () => Response.json({}, { status: 503 });
    assert.equal((await listModels()).status, 'unavailable');
  } finally {
    globalThis.fetch = previous;
    if (original === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = original;
  }
});

test('structured replies, plain explanations and malformed edits stay separate', async () => {
  const prior = globalThis.fetch, original = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'test-only';
  const ask = () => anthropicProvider({ kind: 'chat', system: '', prompt: '', documents: [] });
  const reply = { blocks: [{ type: 'text', text: 'Costs {2}{W}.' }], actions: [] };
  try {
    globalThis.fetch = async (_, init) => {
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.tools.at(-1).input_schema.required, ['blocks', 'actions']);
      return Response.json({ content: [{ type: 'tool_use', name: 'finish_reply', input: reply }] });
    };
    assert.deepEqual(await ask(), reply);
    for (const text of ['Costs {2}{W}.', 'Answer\n```json\n' + JSON.stringify(reply) + '\n```  ']) {
      globalThis.fetch = async () => Response.json({ content: [{ type: 'text', text }] });
      assert.deepEqual(await ask(), reply);
    }
    let attempts = 0;
    globalThis.fetch = async () => {
      attempts += 1;
      return Response.json({
        content: [{ type: 'text', text: attempts > 1 ? 'Yes, this fits white.' : '{"options":[' }],
      });
    };
    const answer = await requestEditorAI({ card, revision: 0, mode: 'change', prompt: 'White?', face: 0 });
    assert.equal(attempts, 2);
    assert.deepEqual(answer.options, []);
    assert.equal(answer.message, 'Yes, this fits white.');
    globalThis.fetch = async () => Response.json({ stop_reason: 'max_tokens', content: [] });
    await assert.rejects(ask(), /cut short/);
  } finally {
    globalThis.fetch = prior;
    if (original === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = original;
  }
});

test('AI sees a real symbol image and proposes a copy without writing a set file', async () => {
  const prior = globalThis.fetch, original = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'test-only';
  const dir = join(fixture, 'symbols');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'aaa-c.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="13"/></svg>');
  let round = 0;
  try {
    globalThis.fetch = async (_, init) => {
      round += 1;
      if (round === 1) return Response.json({ content: [
        { type: 'tool_use', name: 'get_set_symbol', id: 'a', input: { code: 'AAA', rarity: 'common' } },
        { type: 'tool_use', name: 'propose_set_symbol', id: 'b', input: {
          code: 'BBB', rarity: 'common', action: 'copy', fromCode: 'AAA', fromRarity: 'common',
        } },
      ] });
      const results = JSON.parse(String(init?.body)).messages.at(-1).content;
      assert.equal(results[0].content[1].source.media_type, 'image/png');
      assert.match(results[1].content[0].text, /awaiting user approval/);
      return Response.json({ content: [{ type: 'tool_use', name: 'finish_reply', input: { message: 'Please review', options: [] } }] });
    };
    const result = await requestEditorAI({ card, revision: 1, face: 0, mode: 'change', prompt: 'Copy the symbol' });
    assert.equal(result.symbols?.[0].code, 'BBB');
    assert.match(result.symbols![0].image!, /^data:image\/png/);
    assert.deepEqual(await readdir(dir), ['aaa-c.svg']);
  } finally {
    globalThis.fetch = prior;
    if (original === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = original;
  }
});

test('Scryfall research returns both parts, attaches real sources and handles outages', async () => {
  const prior = globalThis.fetch, original = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'test-only';
  const searches: string[] = [];
  let round = 0;
  try {
    globalThis.fetch = async (target, init) => {
      const url = new URL(String(target));
      if (url.hostname === 'api.scryfall.com') {
        assert.equal(url.pathname, '/cards/search');
        assert.equal(new Headers(init?.headers).get('x-api-key'), null);
        searches.push(url.searchParams.get('q')!);
        if (searches.length === 2) return Response.json({}, { status: 503 });
        return Response.json({ total_cards: 1, data: [{
          name: 'Test // Away', scryfall_uri: 'https://scryfall.com/card/tst/1/test', rarity: 'rare',
          card_faces: [{ name: 'Test', oracle_text: 'Flying' }, { name: 'Away', oracle_text: 'Draw a card.' }],
        }] });
      }
      round += 1;
      if (round === 1) return Response.json({ content: ['t:adventure c:u', 't:land'].map((query, i) => ({
        type: 'tool_use', name: 'search_scryfall', id: String(i), input: { query },
      })) });
      const results = JSON.parse(String(init?.body)).messages.at(-1).content;
      assert.match(results[0].content, /Flying.*Draw a card/);
      assert.equal(results[1].is_error, true);
      return Response.json({ content: [{ type: 'tool_use', name: 'finish_reply',
        input: { message: 'A comparison', options: [] } }] });
    };
    const result = await requestEditorAI({ card, revision: 1, face: 0, mode: 'change', prompt: 'Compare' });
    assert.deepEqual(searches, ['t:adventure c:u', 't:land']);
    assert.equal(result.sources?.[0].cards[0].name, 'Test // Away');
    assert.match(result.sources![1].error!, /503/);
  } finally {
    globalThis.fetch = prior;
    if (original === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = original;
  }
});

test('editor compares against the matching baseline and uses earlier turns without guessing from revisions', async () => {
  const baseline = Card.new('adventure').toJson();
  baseline.faces[1].rules = [
    { variant: 'ability', content: 'Draw a card.' },
    { variant: 'inline-reminder', content: 'Then exile this card.' },
  ];
  const draft = structuredClone(baseline);
  draft.faces[0].pt = { power: 2, toughness: 3 };
  const request = {
    card: draft, baseline, revision: 1, mode: 'change' as const, face: 1, prompt: 'What changed?',
    history: [{ question: 'Which spell?', answer: 'The adventure.' }],
  };
  await requestEditorAI(request, async input => {
    const data = JSON.parse(input.prompt);
    assert.deepEqual(data.history, request.history);
    assert.deepEqual(data.changedFields, ['Main · pt']);
    assert.equal(data.baseline.faces[0].pt.toughness, 2);
    assert.equal(data.card.faces[0].pt.toughness, 3);
    assert.match(input.system, /inline-reminder immediately after/);
    return { message: 'Toughness increased by one.', options: [] };
  });
  await assert.rejects(requestEditorAI({ ...request, baseline: card }), /same|belong/);
});

test('small edits are immediate, complete redesigns and multi-field changes require review', async () => {
  const request = { card, face: 0, revision: 3, mode: 'change' as const, prompt: 'Redesign' };
  const full = { ...card, rarity: card.rarity === 'rare' ? 'common' : 'rare' };
  const patches = [{ property: 'name', value: 'Harbor Guide' }];
  const suggest = (edit: object) => requestEditorAI(request, async () => ({
    message: 'A new concept', options: [{ label: 'New concept', reason: '', ...edit }],
  }));
  const quick = await suggest({ patches });
  assert.equal(quick.options[0].quick, true);
  assert.equal(quick.options[0].after?.faces[0].name, 'Harbor Guide');
  const redesign = await suggest({ card: full });
  assert.equal(redesign.options[0].quick, false);
  assert.equal(redesign.before?.rarity, card.rarity);
  assert.equal(redesign.options[0].after?.rarity, full.rarity);
  const multiple = await suggest({ patches: [...patches, { property: 'rarity', value: full.rarity }] });
  assert.equal(multiple.options[0].quick, false);
  await assert.rejects(suggest({ card: full, patches }), /did not pass/);
  await assert.rejects(suggest({ card: { ...full, cid: 'othercid' } }), /did not pass/);
});

test('reject changes to managed metadata and return the failed candidate for one correction', async () => {
  const original = { ...card, tags: { createdAt: '2026', 'art/focus': 'top' } };
  const request = { card: original, face: 0, revision: 4, mode: 'change' as const, prompt: 'Rename it' };
  let attempts = 0;
  const result = await requestEditorAI(request, async ({ prompt }) => {
    attempts += 1;
    const { correction } = JSON.parse(prompt);
    if (attempts === 2) {
      assert.match(correction.problem, /createdAt/);
      assert.match(correction.rejected, /Rejected design/);
    }
    const after = structuredClone(original);
    after.faces[0].name = correction ? 'Harbor Scout' : 'Rejected design';
    if (!correction) after.tags.createdAt = 'tomorrow';
    return { message: 'A name', options: [{ label: 'Scout', reason: '', card: after }] };
  });
  assert.equal(attempts, 2);
  assert.equal(result.options[0].after?.faces[0].name, 'Harbor Scout');
  assert.equal(JSON.stringify(result).includes('Rejected design'), false);
  await assert.rejects(requestEditorAI(request, async () => ({
    message: 'Remove', options: [{ label: 'Remove', reason: '', patches: [{ property: 'tags', value: { deleted: true } }] }],
  })), /did not pass/);
});
