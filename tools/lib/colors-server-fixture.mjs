// The Colors server under test: the real OIDC library against an in-memory
// signed identity provider, a temporary data directory and the Stylos snapshot.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { createApp } from '../../apps/colors-server/app.mjs';
import { createAuth, createOidc } from '../../apps/colors-server/auth.mjs';
import { createStore } from '../../apps/colors-server/store.mjs';
import { buildColorsSnapshot } from '../build-colors-data.mjs';
import { createDraft, exportChanges } from '../../apps/colors/src/model.mjs';
export const snapshot = buildColorsSnapshot(new URL('../../', import.meta.url).pathname);
export const origin = 'https://colors.example.test', issuer = 'https://id.example.test';
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256', use: 'sig' };
function jwt(claims, validSignature = true) {
  const input = [ { alg: 'RS256', kid: 'test' }, claims ].map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).join('.');
  const signature = sign('RSA-SHA256', Buffer.from(input), keys.privateKey);
  if (!validSignature) signature[0] ^= 1;
  return input + '.' + signature.toString('base64url');
}
export function fixture(options = {}) {
  const directory = options.directory ?? mkdtempSync(path.join(tmpdir(), 'stylos-server-'));
  const clock = { now: Date.now() }; const grants = new Map();
  const provider = createOidc({ issuer, origin, clientId: 'colors', clientSecret: 'test-only-secret', customFetch: async (url, init) => {
    const u = new URL(url);
    if (u.pathname === '/.well-known/openid-configuration') return Response.json({ issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token', jwks_uri: issuer + '/jwks',
      response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'], token_endpoint_auth_methods_supported: ['client_secret_post'], code_challenge_methods_supported: ['S256'] });
    if (u.pathname === '/jwks') return Response.json({ keys: [jwk] });
    if (u.pathname === '/token') {
      const parameters = new URLSearchParams(init.body); const grant = grants.get(parameters.get('code')); grants.delete(parameters.get('code'));
      assert(grant, 'the grant exists and is single-use');
      assert.equal(parameters.get('client_secret'), 'test-only-secret');
      assert.equal(createHash('sha256').update(parameters.get('code_verifier')).digest('base64url'), grant.challenge);
      const now = Math.floor(Date.now() / 1000);
      return Response.json({ access_token: 'unused-test-access-token', token_type: 'Bearer', expires_in: 600,
        id_token: jwt({ iss: issuer, aud: options.badAudience ? 'someone-else' : 'colors', sub: options.subject ?? 'owner', name: 'Owner', iat: now, exp: now + 600, nonce: options.badNonce ? 'wrong' : grant.nonce }, !options.badSignature) });
    }
    throw new Error('Unexpected identity request');
  } });
  const auth = createAuth({ origin, allowedSubjects: ['owner'], provider, now: () => clock.now });
  const store = createStore(directory, snapshot), app = createApp({ store, auth });
  const request = (route, init = {}) => app(new Request(origin + route, init));
  async function login() {
    const start = await request('/auth/login'); assert.equal(start.status, 303);
    const url = new URL(start.headers.get('location'));
    assert.equal(url.origin, issuer); assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    const state = url.searchParams.get('state'); const callback = '/auth/callback?code=test-code&state=' + state;
    grants.set('test-code', { nonce: url.searchParams.get('nonce'), challenge: url.searchParams.get('code_challenge') });
    const loginCookie = start.headers.getSetCookie()[0].split(';')[0];
    const response = await request(options.badState ? callback + 'wrong' : callback, { headers: { Cookie: loginCookie } });
    return { response, loginCookie, callback, cookie: response.headers.getSetCookie().find(value => value.startsWith('__Host-colors-session='))?.split(';')[0] };
  }
  const draft = createDraft(snapshot); draft['indigo/700'].light = '#123456';
  return { app, request, login, auth, store, clock, directory, patch: exportChanges(snapshot, draft), close() { rmSync(directory, { recursive: true, force: true }); } };
}

/** A signed-in owner: the session cookie and the headers a write needs. */
export async function owner(f) {
  const { cookie } = await f.login();
  const session = await (await f.request('/api/session', { headers: { Cookie: cookie } })).json();
  return { cookie, read: { Cookie: cookie }, write: { Cookie: cookie, Origin: origin, 'X-CSRF-Token': session.csrf, 'Content-Type': 'application/json' } };
}
