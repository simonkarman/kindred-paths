import { collectionStatus, publishChanges } from '@/core/workspace/publish';
import { apiResult, readJson } from '@/lib/api-response';
export const runtime = 'nodejs';
export const GET = () => apiResult(collectionStatus);
export const POST = (request: Request) => apiResult(async () => publishChanges(await readJson(request)));
