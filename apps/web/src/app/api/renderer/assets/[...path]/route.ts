import { readRendererAsset } from '@/core/render/browser-assets';
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    const { path } = await params;
    const result = await readRendererAsset(path);
    const custom = path.slice(0, 4).join('/') === 'img/setSymbols/official/custom';
    return new Response(new Uint8Array(result.bytes), {
      headers: { 'Content-Type': result.contentType, 'Cache-Control': custom ? 'no-store' : 'public, max-age=3600' } });
  } catch { return new Response('Asset not found', { status: 404 }); }
}
