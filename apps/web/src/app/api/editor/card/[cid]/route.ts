import { readVersionedCard } from '@/core/collection/mutations';
import { OperationError } from '@/core/operations';
import { apiResult } from '@/lib/api-response';
export async function GET(_request: Request, context: { params: Promise<{ cid: string }> }) {
  return apiResult(async () => {
    const result = await readVersionedCard((await context.params).cid);
    if (!result) throw new OperationError('Card not found', 404);
    return result;
  });
}
