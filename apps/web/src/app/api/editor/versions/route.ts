import { cardVersions } from '@/core/workspace/git';
import { apiResult } from '@/lib/api-response';

export const GET = (request: Request) =>
  apiResult(() => cardVersions(new URL(request.url).searchParams.get('cid') ?? ''));
