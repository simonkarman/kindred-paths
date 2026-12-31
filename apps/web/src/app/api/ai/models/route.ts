import { listModels } from '@/core/ai/models';
import { apiResult } from '@/lib/api-response';
export async function GET() {
  return apiResult(listModels);
}
