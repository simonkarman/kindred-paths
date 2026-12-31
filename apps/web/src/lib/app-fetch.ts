// CloudFront signs the Lambda origin request. The browser supplies the payload digest.
export async function appFetch(url: string, init: RequestInit = {}) {
  if (process.env.NEXT_PUBLIC_KP_HOSTED !== '1' || typeof init.body !== 'string') return fetch(url, init);
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(init.body));
  const headers = new Headers(init.headers);
  headers.set('x-amz-content-sha256', Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join(''));
  return fetch(url, { ...init, headers });
}
