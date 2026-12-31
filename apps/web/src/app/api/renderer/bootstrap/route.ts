import { rendererBootstrap } from '@/core/render/browser-assets';
export async function GET() {
  return new Response(await rendererBootstrap(), { headers: {
    'Content-Type': 'text/html', 'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
      + "frame-src 'none'; connect-src 'self'",
  } });
}
