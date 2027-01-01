import { createHash, randomBytes } from 'node:crypto';
import { CognitoJwtVerifier } from 'aws-jwt-verify';

const cookie = (key, value, seconds) =>
  '__Host-kp-' + key + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + seconds;

function read(req, key) {
  const name = '__Host-kp-' + key + '=';
  return req.headers.cookie?.split(/;\s*/).find(part => part.startsWith(name))?.slice(name.length);
}

const nonce = () => randomBytes(32).toString('base64url');

export function authentication(
  { KP_POOL_ID: userPoolId, KP_CLIENT_ID: clientId, KP_LOGIN: login, KP_ORIGIN: origin },
  { request = fetch, verify } = {},
) {
  const verifier = verify ?? CognitoJwtVerifier.create({ userPoolId, tokenUse: 'access', clientId });
  const redirect = origin + '/auth/callback';
  const client = { client_id: clientId, redirect_uri: redirect };

  async function editor(token) {
    if (!token) return false;
    try {
      const payload = await verifier.verify(token);
      return payload['cognito:groups']?.includes('editors') === true;
    } catch { return false; }
  }

  const clear = ['login', 'session', 'refresh'].map(name => cookie(name, '', 0));
  const access = tokens => cookie('session', tokens.access_token, Math.min(3600, tokens.expires_in));
  const post = (endpoint, params) => request(login + '/oauth2/' + endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    body: new URLSearchParams({ client_id: clientId, ...params }),
  });

  async function authorized(req, res) {
    if (await editor(read(req, 'session'))) return true;
    const refresh = read(req, 'refresh');
    if (!refresh) return false;
    const result = await post('token', { grant_type: 'refresh_token', refresh_token: refresh });
    if (result.ok) {
      const tokens = await result.json();
      if (await editor(tokens.access_token)) {
        // The non-rotating refresh cookie keeps its original, absolute expiry.
        res.setHeader('Set-Cookie', [access(tokens)]);
        return true;
      }
    } else if (result.status !== 400 || (await result.json()).error !== 'invalid_grant') {
      // Preserve the session through a temporary provider failure.
      throw new Error('Session renewal unavailable');
    }
    res.setHeader('Set-Cookie', clear.slice(1));
    return false;
  }

  async function route(req, res, url) {
    const go = (location, cookies) => res.writeHead(303, { location, 'Set-Cookie': cookies }).end();
    if (url.pathname === '/auth/login') {
      const state = nonce(), verifier = nonce();
      const params = new URLSearchParams({
        ...client, response_type: 'code', scope: 'openid email', state, code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      });
      return go(login + '/oauth2/authorize?' + params, [cookie('login', state + '.' + verifier, 600)]);
    }
    if (url.pathname === '/auth/logout') {
      const token = read(req, 'refresh');
      if (token) await post('revoke', { token }).catch(() => undefined);
      res.setHeader('Clear-Site-Data', '"cache", "storage"');
      return go(login + '/logout?' + new URLSearchParams({ client_id: clientId, logout_uri: origin + '/' }), clear);
    }
    if (url.pathname === '/auth/retry') {
      return res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' }).end(
        '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">'
        + '<title>Sign in · Kindred Paths</title><link rel="stylesheet" href="/gallery.css">'
        + '<header><a href="/" class="brand">Kindred Paths</a></header><section class="retry">'
        + '<h1>Sign in again</h1><p>This sign-in link has expired or was opened in another browser. '
        + 'Start here using your invited editor account.</p><a href="/auth/login">Sign in</a> · <a href="/">Browse cards</a></section>',
      );
    }
    const [state, proof] = (read(req, 'login') ?? '').split('.');
    const code = url.searchParams.get('code');
    if (url.pathname === '/auth/callback' && code && proof && state && state === url.searchParams.get('state')) {
      const result = await post('token', { ...client, code, grant_type: 'authorization_code', code_verifier: proof });
      if (result.ok) {
        const tokens = await result.json();
        if (tokens.refresh_token && await editor(tokens.access_token)) return go(origin + '/', [
          clear[0], access(tokens), cookie('refresh', tokens.refresh_token, 30 * 86400),
        ]);
      }
    }
    if (url.pathname !== '/auth/callback') return res.writeHead(404).end();
    return go(origin + '/auth/retry', [clear[0]]);
  }

  return { route, authorized };
}
