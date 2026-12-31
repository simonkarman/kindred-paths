import { demoProvider } from '@/core/ai/demo';
import { ChatRequestSchema } from '@kindred-paths/shared';
import { sendChatMessage } from '@/core/workspace/chat';
import { apiResult, readJson } from '@/lib/api-response';
export const runtime = 'nodejs';
export const POST = (request: Request) =>
  apiResult(async () =>
    sendChatMessage(ChatRequestSchema.parse(await readJson(request)), demoProvider(), request.signal),
  );
