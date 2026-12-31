import { getPreviewContext } from '@/core/render/preview-context';
export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== 'object' || (input.rarity !== undefined && typeof input.rarity !== 'string')) {
    return Response.json({ error: 'Invalid preview context' }, { status: 400 });
  }
  return Response.json(getPreviewContext(input));
}
