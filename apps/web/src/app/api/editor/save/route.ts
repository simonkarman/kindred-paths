import { saveCard } from '@/core/collection/mutations';
import { apiResult, readJson } from '@/lib/api-response';
export async function POST(request: Request) {
  return apiResult(async () => saveCard((await readJson(request)) as Parameters<typeof saveCard>[0]));
}
