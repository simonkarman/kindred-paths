import { listThreads, readThread, recordChoice } from '@/core/ai/card-threads';
import { apiResult, readJson } from '@/lib/api-response';

export const GET = (request: Request) => apiResult(async () => {
  const id = new URL(request.url).searchParams.get('id');
  return id ? await readThread(id) : await listThreads();
});
export const POST = (request: Request) => apiResult(async () => recordChoice(await readJson(request)));
