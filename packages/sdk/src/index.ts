import {
  CardIdSchema, SerializedCardSchema, filterCardsBasedOnSearch,
  generateCardId, requireValidCard, type SerializedCard,
} from '@kindred-paths/shared';

export type { SerializedCard };
export type VersionedCard = { card: SerializedCard; version: string };

export class KindredError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

export function verify(input: unknown): SerializedCard {
  return requireValidCard(SerializedCardSchema.strict().parse(input));
}

function versioned(input: unknown, cid: string): VersionedCard {
  if (!input || typeof input !== 'object' || !('card' in input) ||
    !('version' in input) || typeof input.version !== 'string' || !input.version)
    throw new Error('Expected { card, version } from kp get');
  const card = SerializedCardSchema.strict().parse(input.card);
  if (card.cid !== cid) throw new Error('Card ID does not match the requested ID');
  return { card, version: input.version };
}

/** A client for saved cards. Drafts and Git operations stay in the app. */
export class KindredClient {
  private readonly base: URL;
  constructor(url = process.env.KP_SERVER_URL || 'http://127.0.0.1:3000', private readonly request = fetch) {
    this.base = new URL(url.endsWith('/') ? url : url + '/');
    if (!['http:', 'https:'].includes(this.base.protocol) || this.base.search || this.base.hash)
      throw new Error('Set KP_SERVER_URL to the HTTP address of the running editor');
  }

  private async send(path: string, body?: unknown) {
    const response = await this.request(new URL('api/' + path, this.base), {
      redirect: 'error',
      signal: AbortSignal.timeout(90000),
      ...(body === undefined ? {} : {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (!response.ok) {
      const problem = await response.json().catch(() => null) as { error?: string; code?: string } | null;
      throw new KindredError(problem?.error || 'Request failed (' + response.status + ')', response.status, problem?.code);
    }
    return response;
  }

  async search(query = '') {
    const cards = SerializedCardSchema.array().parse(await (await this.send('cards')).json());
    return filterCardsBasedOnSearch(cards, query);
  }

  async conversations(params: { id?: string; query?: string; offset?: number; limit?: number } = {}) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined) query.set(key, String(value));
    return (await this.send('editor/conversations?' + query)).json() as Promise<unknown>;
  }

  async get(cid: string) {
    const response = await this.send('editor/card/' + CardIdSchema.parse(cid));
    return versioned(await response.json(), cid);
  }

  async image(cid: string, face = 0) {
    if (face !== 0 && face !== 1) throw new Error('Face must be 0 or 1');
    const response = await this.send('render/' + CardIdSchema.parse(cid) + '/' + face + '?variant=png');
    if (response.headers.get('content-type')?.split(';')[0] !== 'image/png')
      throw new Error('Expected a PNG from the render API');
    return Buffer.from(await response.arrayBuffer());
  }

  private async save(card: SerializedCard, expectedVersion: string | null) {
    const response = await this.send('editor/save', { card: verify(card), expectedVersion });
    return versioned(await response.json(), card.cid);
  }

  async create(input: unknown) {
    if (!input || typeof input !== 'object') throw new Error('Expected a card object');
    const card = verify({ cid: generateCardId(), ...input });
    return this.save(card, null);
  }

  async update(cid: string, input: unknown) {
    const { card, version } = versioned(input, CardIdSchema.parse(cid));
    return this.save(card, version);
  }

  async softDelete(cid: string, version: string) {
    const current = await this.get(cid);
    if (current.version !== version) throw new KindredError('Reload the card before deleting', 409, 'version_conflict');
    const { card } = current;
    return this.save({ ...card, tags: { ...card.tags, deleted: true } }, version);
  }
}
