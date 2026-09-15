import { getMechanics } from '@/core/collection/mechanics';
import { apiResult } from '@/lib/api-response';
export async function GET() {
  return apiResult(getMechanics);
}
