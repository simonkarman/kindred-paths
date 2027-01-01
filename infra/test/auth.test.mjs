import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authentication } from '../runtime/auth.mjs';

const origin = 'https://app.example';
const env = { KP_CLIENT_ID: 'web', KP_LOGIN: 'https://login.example', KP_ORIGIN: origin };
const req = cookie => ({ headers: { cookie } });
const fresh = { access_token: 'editor', expires_in: 3600 };
function setup(response) {
  const calls = [];
  const auth = authentication(env, {
    verify: { verify: async token => ({ 'cognito:groups': token === 'editor' ? ['editors'] : [] }) },
    request: async (url, { body }) => { calls.push([url, Object.fromEntries(body)]); return response; },
  });
  const res = {
    setHeader(name, value) { this[name] = value; },
    writeHead(status, headers) { Object.assign(this, headers); return { end() {} }; },
  };
  return { auth, res, calls };
}

test('PKCE callback sets an absolute 30-day refresh cookie only for editors', async () => {
  for (const token of ['editor', 'other']) {
    const { auth, res } = setup(Response.json({ ...fresh, access_token: token, refresh_token: 'secret' }));
    await auth.route(req('__Host-kp-login=s.proof'), res, new URL('/auth/callback?state=s&code=c', origin));
    if (token === 'editor') {
      assert.match(res['Set-Cookie'][2], /__Host-kp-refresh=secret; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
    } else assert.equal(res['Set-Cookie'].length, 1);
  }
});

const refresh = '__Host-kp-refresh=secret';
test('valid access bypasses renewal and an expired session only renews access', async () => {
  const { auth, calls, res } = setup(Response.json(fresh));
  assert.ok(await auth.authorized(req(refresh + '; __Host-kp-session=editor'), res));
  assert.equal(calls.length, 0);
  assert.ok(await auth.authorized(req(refresh), res));
  assert.deepEqual(calls, [[env.KP_LOGIN + '/oauth2/token', {
    grant_type: 'refresh_token', client_id: 'web', refresh_token: 'secret',
  }]]);
  assert.equal(res['Set-Cookie'].length, 1);
  assert.match(res['Set-Cookie'][0], /session=editor;.*Max-Age=3600$/);
});

test('lost membership and revoked grants clear access, transient outages preserve the cookie', async () => {
  for (const response of [Response.json({ access_token: 'other' }), Response.json({ error: 'invalid_grant' }, { status: 400 })]) {
    const { auth, res } = setup(response);
    assert.equal(await auth.authorized(req(refresh), res), false);
    assert.equal(res['Set-Cookie'].length, 2);
    for (const cookie of res['Set-Cookie']) assert.match(cookie, /Max-Age=0$/);
  }
  const { auth, res } = setup(new Response('', { status: 503 }));
  await assert.rejects(auth.authorized(req(refresh), res));
  assert.equal(res['Set-Cookie'], undefined);
});

test('sign out revokes the grant and clears every cookie', async () => {
  const { auth, res, calls } = setup(new Response());
  await auth.route(req(refresh), res, new URL('/auth/logout', origin));
  assert.deepEqual(calls, [[env.KP_LOGIN + '/oauth2/revoke', { client_id: 'web', token: 'secret' }]]);
  assert.equal(res['Set-Cookie'].length, 3);
  for (const cookie of res['Set-Cookie']) assert.match(cookie, /Max-Age=0$/);
});
