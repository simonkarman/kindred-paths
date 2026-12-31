import { z } from 'zod';
import { savedConversations } from '@/core/ai/archive';
import { apiResult } from '@/lib/api-response';

const options = z.object({
  id: z.string().regex(/^(chat:)?[a-f0-9-]{36}$/i).optional(),
  query: z.string().max(512).default(''),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(40).default(20),
});

export function GET(request: Request) {
  return apiResult(() => savedConversations(options.parse(Object.fromEntries(new URL(request.url).searchParams))));
}
