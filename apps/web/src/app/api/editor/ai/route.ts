import { demoProvider } from '@/core/ai/demo';
import { askAboutCard } from '@/core/ai/card-threads';
import { apiResult, readJson } from '@/lib/api-response';

export const POST = (request: Request) =>
  apiResult(async () => askAboutCard(await readJson(request), demoProvider(), request.signal));
