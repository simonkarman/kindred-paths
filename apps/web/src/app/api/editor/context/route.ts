import { getEditorContext } from '@/core/editor/context';
import { apiResult } from '@/lib/api-response';
export async function GET() {
  return apiResult(async () => getEditorContext());
}
