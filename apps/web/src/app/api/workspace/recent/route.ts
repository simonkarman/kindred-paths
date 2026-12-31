import { getRecentChanges } from '@/core/workspace/operations';
import { apiResult } from '@/lib/api-response';
export const runtime = 'nodejs';
export const GET = () => apiResult(getRecentChanges);
