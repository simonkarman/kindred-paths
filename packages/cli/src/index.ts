import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { KindredClient, verify, type SerializedCard } from '@kindred-paths/sdk';

const help = `kp · Kindred Paths
  search [query]                    filter saved cards with the gallery syntax
  get <cid...>                      read { card, version } for editing
  verify                            check card JSON locally
  create                            save one new card (CID optional)
  update <cid>                      save edited get output with its original version
  delete <cid> --version <version>  mark a saved card deleted
  image <cid> [--face 0|1]          write PNG bytes to stdout or --output <new file>
  collector-number next --set <code> [--count N]

Use --file <path> or stdin for verify, create and update.
Search and get support --format table. Default output is JSON.
Set KP_SERVER_URL to the running editor. Changes save immediately without a Git commit.`;

async function input(file?: string): Promise<unknown> {
  if (file) return JSON.parse(await readFile(file, 'utf8'));
  if (process.stdin.isTTY) throw new Error('Provide --file or pipe card JSON to stdin');
  process.stdin.setEncoding('utf8');
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return JSON.parse(text);
}

function table(cards: SerializedCard[]) {
  console.table(cards.map(c => ({
    id: c.cid, set: c.tags?.set ?? '', number: c.collectorNumber,
    name: c.faces.map(f => f.name).join(' // '), rarity: c.rarity,
  })));
}

function print(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}

const flags: Record<string, string[]> = {
  search: ['format'], get: ['format'], image: ['face', 'output'],
  verify: ['file'], create: ['file'], update: ['file'], delete: ['version'],
  'collector-number': ['set', 'count'],
};

export async function main([command, ...args]: string[]) {
  if (!command || command === '--help' || command === 'help') return console.log(help);
  if (!Object.hasOwn(flags, command)) throw new Error('Unknown command. Run kp --help');
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: Object.fromEntries(flags[command].map(key => [key, { type: 'string' as const }])),
  });
  const { format, file, version, output, face, set, count } = values;
  if (format !== undefined && format !== 'json' && format !== 'table') throw new Error('Use --format json or table');
  const expected = ['create', 'verify'].includes(command) ? 0 : 1;
  const validCount = command === 'search' || (command === 'get' ? positionals.length > 0 : positionals.length === expected);
  if (!validCount) throw new Error('Unexpected argument count. Run kp --help');
  const [id] = positionals;
  if (command === 'verify') {
    const data = await input(file);
    const card = data && typeof data === 'object' && 'card' in data ? data.card : data;
    // Card files keep their CID in the filename. Validate file and create inputs too.
    const needsId = card && typeof card === 'object' && !('cid' in card);
    verify(needsId ? { ...card, cid: 'validate' } : card);
    return print({ valid: true });
  }
  const client = new KindredClient();
  switch (command) {
    case 'search': {
      const cards = await client.search(positionals.join(' '));
      return format === 'table' ? table(cards) : print(cards);
    }
    case 'get': {
      const cards = await Promise.all(positionals.map(cid => client.get(cid)));
      return format === 'table' ? table(cards.map(c => c.card)) : print(cards.length === 1 ? cards[0] : cards);
    }
    case 'create': return print(await client.create(await input(file)));
    case 'update': return print(await client.update(id, await input(file)));
    case 'delete':
      if (!version) throw new Error('Supply --version from kp get');
      return print(await client.softDelete(id, version));
    case 'image': {
      if (face !== undefined && face !== '0' && face !== '1') throw new Error('Use --face 0 or 1');
      if (!output && process.stdout.isTTY) throw new Error('Use --output <file> or redirect PNG bytes to a file');
      const png = await client.image(id, Number(face ?? 0));
      if (!output) {
        process.stdout.write(png);
        return;
      }
      await writeFile(output, png, { flag: 'wx' });
      return print({ path: output, bytes: png.length });
    }
    case 'collector-number': {
      const n = Number(count ?? 1);
      if (id !== 'next' || !set?.trim() || !Number.isSafeInteger(n) || n < 1 || n > 1000)
        throw new Error('Use collector-number next --set <code> [--count 1..1000]');
      const cards = await client.search();
      const taken = new Set(cards.filter(c => String(c.tags?.set).toLowerCase() === set.toLowerCase())
        .map(c => c.collectorNumber));
      const available = [];
      for (let i = 1; available.length < n; i++) if (!taken.has(i)) available.push(i);
      return print(available);
    }
  }
}
