import { cardCheckpoints, checkpointChanges } from '@/core/workspace/git';
import { apiResult } from '@/lib/api-response';

export function GET(request: Request) {
  const revision = new URL(request.url).searchParams.get('revision');
  return revision ? apiResult(() => checkpointChanges(revision)) : apiResult(cardCheckpoints);
}
