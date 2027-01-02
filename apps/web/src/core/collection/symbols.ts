import { lstat, readFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { symbolRarities, type SymbolProposal, type SymbolRarity } from '@kindred-paths/shared';
import { getCardconjurerPath, getCollectionPath } from '../config';
import { OperationError } from '../operations';
import { contentVersion, withOperationLock, writeTextAtomic } from '../storage';

const custom = () => join(getCollectionPath(), 'symbols');
const bundled = () => join(getCardconjurerPath(), 'img/setSymbols');
const blank = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
const pattern = /^([a-z0-9]{3,12})-([curm])\.(svg|png)$/i;
type Args = Record<string, unknown>;
type SetEntry = { code: string; custom: SymbolRarity[]; bundled: SymbolRarity[] };
const pngCodes = ['a22', 'a23', 'hlw', 'j22'];
const aliases = new Map([['anb', 'ana'], ['tsb', 'tsp']]);

function target(args: Args) {
  const code = String(args.code ?? '').toLowerCase();
  const rarity = symbolRarities.find(r => r === args.rarity);
  if (!/^[a-z0-9]{3,12}$/.test(code) || !rarity) throw new OperationError('Choose a set code and rarity.');
  return { code, rarity, file: join(custom(), code + '-' + rarity[0] + '.svg') };
}
async function files(dir: string) {
  try { return (await readdir(dir, { withFileTypes: true })).filter(e => e.isFile()).map(e => e.name); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
}
export async function symbolCatalog() {
  const sets = new Map<string, SetEntry>();
  const add = (file: string, group: 'custom' | 'bundled') => {
    const match = pattern.exec(file);
    if (!match) return;
    const code = match[1].toUpperCase();
    const item = sets.get(code) ?? { code, custom: [], bundled: [] } as SetEntry;
    const rarity = symbolRarities.find(r => r[0] === match[2])!;
    if (!item[group].includes(rarity)) item[group].push(rarity);
    sets.set(code, item);
  };
  for (const f of await files(custom())) if (f.endsWith('.svg')) add(f, 'custom');
  for (const f of await files(join(bundled(), 'official'))) if (f.endsWith('.svg')) add(f, 'bundled');
  for (const f of await files(join(bundled(), 'custom'))) {
    if (/^(a22|a23|hlw|j22)-[curm]\.png$|^joe-[curm]\.svg$/i.test(f)) add(f, 'bundled');
  }
  for (const [alias, source] of aliases) {
    for (const rarity of sets.get(source.toUpperCase())?.bundled ?? []) add(alias + '-' + rarity[0] + '.svg', 'bundled');
  }
  return [...sets.values()].sort((a, b) => Number(!!b.custom.length) - Number(!!a.custom.length) || a.code.localeCompare(b.code));
}

async function read(path: string) {
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size > 400000) throw new OperationError('Unsupported symbol file.');
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
export function bundledSymbolPath(code: string, rarity: string) {
  const png = pngCodes.includes(code);
  const name = code === 'j22' ? 'J22' : aliases.get(code) ?? code;
  return (png || code === 'joe' ? 'custom/' : 'official/') + name + '-' + rarity[0] + (png ? '.png' : '.svg');
}

async function original(code: string, rarity: string) {
  return read(join(bundled(), bundledSymbolPath(code, rarity)));
}

async function pixels(input: Buffer, size: number) {
  const png = await sharp(input, { limitInputPixels: 16_000_000 })
    .resize(size, size, { fit: 'inside' }).png().toBuffer();
  return 'data:image/png;base64,' + png.toString('base64');
}

export async function getSymbol(args: Args, size = 160) {
  const { code, rarity, file } = target(args);
  const [override, base] = await Promise.all([read(file), original(code, rarity)]);
  const hidden = override?.toString() === blank;
  const image = args.bundled === true ? base : hidden ? undefined : override ?? base;
  return {
    code: code.toUpperCase(), rarity, version: contentVersion(override?.toString('base64') ?? ''),
    source: !image ? hidden && !args.bundled ? 'hidden' : 'missing' : image === base ? 'bundled' : 'custom',
    hasOriginal: !!base, image: image ? await pixels(image, size) : undefined,
  };
}

// Never publish user-supplied SVG markup. Decode inert artwork once and store a
// self-contained PNG in an SVG wrapper compatible with the collection format.
async function normalize(input: unknown) {
  if (typeof input !== 'string' || input.length > 200000) throw new OperationError('Use an SVG or PNG under 145 KB.');
  const png = input.startsWith('data:image/png;base64,');
  const bytes = png ? Buffer.from(input.slice(22), 'base64') : Buffer.from(input);
  const unsafe = /<!DOCTYPE|<!ENTITY|<\s*(?:script|image|use|foreignObject|filter|animate)\b|on\w+\s*=|href\s*=|@import|url\(\s*['"]?(?!#)/i;
  if (png ? bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' :
    !/<svg[\s>]/i.test(input) || unsafe.test(input))
    throw new OperationError('Use a self-contained SVG with simple paths, or upload a transparent PNG.');
  try {
    const image = await pixels(bytes, 384);
    if (image.length > 200000) throw new Error();
    const { width, height } = await sharp(Buffer.from(image.slice(22), 'base64')).metadata();
    return { image, svg: '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' +
      width + '" height="' + height + '"><image width="100%" height="100%" xlink:href="' + image + '"/></svg>' };
  } catch { throw new OperationError('Cannot decode that symbol. Try a smaller SVG or PNG.'); }
}

async function prepare(args: Args) {
  const { code, rarity, file } = target(args);
  if (code.length !== 3) throw new OperationError('Card set codes must have three letters or digits.');
  const current = await getSymbol({ code, rarity });
  if (args.version !== current.version) throw new OperationError('Symbol changed. Reopen this rarity before saving.', 409);
  const info = { code: current.code, rarity, version: current.version };
  if (args.action === 'remove') {
    if (!['hidden', 'custom'].includes(current.source)) throw new OperationError('No custom symbol to remove.');
    return { file, proposal: { ...info, action: 'remove' } as SymbolProposal, svg: undefined };
  }
  if (args.action === 'hide') return { file, proposal: { ...info, action: 'hide' } as SymbolProposal, svg: blank };
  if (args.action !== 'set' && args.action !== 'copy') throw new OperationError('Unknown symbol action.');
  const source = args.action === 'copy' ? (await getSymbol({
    code: args.fromCode, rarity: args.fromRarity, bundled: args.fromBundled,
  }, 384)).image : args.image;
  const { image, svg } = await normalize(source);
  return { file, proposal: { ...info, action: 'set', image } as SymbolProposal, svg };
}

export async function proposeSymbol(args: Args) {
  return (await prepare(args)).proposal;
}

export async function changeSymbol(args: Args) {
  return withOperationLock(target(args).file, async () => {
    const { file, svg } = await prepare(args);
    if (svg === undefined) await unlink(file);
    else await writeTextAtomic(file, svg);
    return getSymbol({ code: args.code, rarity: args.rarity });
  });
}
