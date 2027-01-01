import { createHash } from 'node:crypto';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { canonical, Layout } from '@kindred-paths/shared';

export const digest = value => createHash('sha256').update(value).digest('hex');
const formats = { thumb: 'image/webp', preview: 'image/webp', png: 'image/png' };

// Keep Playwright and native image libraries out of the signed-out cache-hit path.
async function generate(card, side) {
  const { createChromiumRenderer } = await import('@kindred-paths/renderer/cardconjurer/chromium');
  const { default: sharp } = await import('sharp');
  const renderer = await createChromiumRenderer();
  try {
    const { png } = await renderer.render({ ...card, __faceIndex: side });
    const resize = (width, quality) => sharp(png).resize(width).webp({ quality }).toBuffer();
    const [thumb, preview] = await Promise.all([resize(488, 82), resize(1100, 92)]);
    return { png, thumb, preview };
  } finally { await renderer.close(); }
}

// No cache keys or S3 paths come from the client. The caller must first authorize
// the current card in the current snapshot, even for an If-None-Match request.
export function images(client, bucket, rendererVersion, assets, render = generate, library) {
  const key = (card, side, variant) => ({
    Bucket: bucket,
    Key: library?.prepared(card, side, variant) ?? 'renders/' + digest(canonical([rendererVersion, assets(card), card, side])) + '/' + variant,
  });
  async function read(object) {
    try {
      const result = await client.send(new GetObjectCommand(object));
      return Buffer.from(await result.Body.transformToByteArray());
    } catch (error) {
      if (error.name !== 'NoSuchKey' && error.$metadata?.httpStatusCode !== 404) throw error;
    }
  }

  async function serve(req, res, card, side, requested, versioned = false) {
    const variant = Object.hasOwn(formats, requested) ? requested : 'png';
    if (!card.faces[side] || (side && !new Layout(card.layout).isDualRenderLayout())) return res.writeHead(404).end();
    const object = key(card, side, variant);
    const etag = '"' + digest(object.Key) + '"';
    // Only signed-in thumbnails have versioned URLs. Keep sessions isolated,
    // and recheck publication on every anonymous request.
    if (versioned && variant === 'thumb') {
      res.setHeader('Vary', 'Cookie');
      res.setHeader('Cache-Control', 'private, max-age=3600');
    } else res.setHeader('Cache-Control', 'private, no-cache');
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) return res.writeHead(304).end();
    const body = await bytes(card, side, variant);
    res.writeHead(200, { 'Content-Type': formats[variant] }).end(body);
  }

  async function bytes(card, side, variant) {
    let body = await read(key(card, side, variant));
    if (!body) {
      await library?.ensureFiles();
      await library?.prepare(card);
      const files = await render(card, side);
      body = files[variant];
      // A simultaneous cold miss should never replace an existing version.
      await Promise.all(Object.entries(files).map(async ([name, bytes]) => {
        if (library?.prepared(card, side, name)) return;
        try {
          await client.send(new PutObjectCommand({
            ...key(card, side, name), Body: bytes, IfNoneMatch: '*', ContentType: formats[name],
          }));
        } catch (error) {
          if (error.$metadata?.httpStatusCode !== 412) console.error('Could not cache render', error.name);
        }
      }));
    }
    return body;
  }

  async function preview(card, side) {
    const { default: sharp } = await import('sharp');
    return sharp(await bytes(card, side, 'preview')).resize(820).jpeg({ quality: 90 }).toBuffer();
  }

  async function thumbnails(cards) {
    const result = {};
    let remaining = 1_500_000;
    // Keep HTML well below the Lambda response limit. Larger collections lazy-load the rest.
    const batch = cards.slice(0, 24);
    const previews = await Promise.all(batch.map(async card => {
      return read(key(card, 0, 'thumb')).catch(() => undefined);
    }));
    previews.forEach((bytes, index) => {
      if (!bytes || bytes.length > remaining) return;
      remaining -= bytes.length;
      result[batch[index].cid] = 'data:image/webp;base64,' + bytes.toString('base64');
    });
    return result;
  }

  // The MCP preview and gallery thumbnail are different S3 objects. Report
  // thumbnail availability without sending the object key or any credentials.
  async function thumbnailStatus(card, side) {
    const object = key(card, side, 'thumb');
    try {
      const result = await client.send(new HeadObjectCommand(object));
      return { cached: true, source: object.Key.startsWith('library/') ? 'import' : 'render',
        bytes: result.ContentLength, updated: result.LastModified };
    } catch (error) {
      return { cached: error.$metadata?.httpStatusCode === 404 || error.name === 'NoSuchKey' ? false : null };
    }
  }

  return { serve, thumbnails, preview, thumbnailStatus };
}
