import { demoProvider } from '@/core/ai/demo';
import { requestEditorAI } from '@/core/ai/editor';
import { apiResult, readJson } from '@/lib/api-response';
export async function POST(request: Request) {
  return apiResult(async () =>
    requestEditorAI(
      (await readJson(request)) as Parameters<typeof requestEditorAI>[0],
      demoProvider(),
      request.signal,
    ),
  );
}
