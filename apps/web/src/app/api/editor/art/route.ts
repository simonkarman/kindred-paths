import { listArtwork, artworkThumbnail } from '@/core/collection/artwork';
import { apiResult } from '@/lib/api-response';

export async function GET(request: Request) {
  const file = new URL(request.url).searchParams.get('file');
  if (file === null) return apiResult(listArtwork);
  try {
    return new Response(new Uint8Array(await artworkThumbnail(file)), {
      headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=300' },
    });
  } catch {
    return new Response('Artwork unavailable', { status: 404 });
  }
}
