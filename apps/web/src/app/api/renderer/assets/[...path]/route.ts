import { readRendererAsset } from '@/core/render/browser-assets';
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    const result = await readRendererAsset((await params).path);
    return new Response(new Uint8Array(result.bytes), { headers: { 'Content-Type': result.contentType, 'Cache-Control': 'public, max-age=3600' } });
  } catch { return new Response('Asset not found', { status: 404 }); }
}
