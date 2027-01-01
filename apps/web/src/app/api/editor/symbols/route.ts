import { symbolRarities } from '@kindred-paths/shared';
import { changeSymbol, getSymbol, proposeSymbol, symbolCatalog } from '@/core/collection/symbols';
import { apiResult, readJson } from '@/lib/api-response';
import { OperationError } from '@/core/operations';

export async function GET(request: Request) {
  return apiResult(async () => {
    const params = new URL(request.url).searchParams;
    if (params.has('code')) return getSymbol({
      code: params.get('code'), rarity: params.get('rarity'), bundled: params.get('bundled') === 'true',
    });
    if (params.has('codes')) {
      const codes = params.get('codes')!.split(',');
      if (codes.length > 12) throw new OperationError('Choose up to 12 sets.');
      return Promise.all(codes.flatMap(code => symbolRarities.map(rarity => getSymbol({ code, rarity }, 80))));
    }
    const query = params.get('query')?.trim().toUpperCase() ?? '';
    const list = (await symbolCatalog()).filter(set => set.code.includes(query));
    const offset = Math.max(0, Number(params.get('offset')) || 0);
    const limit = Math.min(500, Math.max(1, Number(params.get('limit')) || 500));
    return { total: list.length, sets: list.slice(offset, offset + limit), nextOffset: offset + limit < list.length ? offset + limit : null };
  });
}
export async function POST(request: Request) {
  return apiResult(async () => {
    const args = await readJson(request) as Record<string, unknown>;
    return args.preview === true ? proposeSymbol(args) : changeSymbol(args);
  });
}
