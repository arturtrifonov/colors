import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { createStore } from '../apps/colors-server/store.mjs';
import { assignRole, assignScale, createDraft, exportChanges, noAssignments } from '../apps/colors/src/model.mjs';
import { fixture, origin, snapshot } from './lib/colors-server-fixture.mjs';
test('public token reads work, while guests and forged cookies cannot read or save the working instance', async () => {
  const f = fixture(); try {
    const bundle = await f.request('/stylos-colors.figma.json'); assert.equal(bundle.status, 200); assert.equal(bundle.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual((await bundle.json()).palette, snapshot.palette);
    assert.deepEqual(await (await f.request('/api/session')).json(), { user: null });
    for (const [route, method] of [['/api/stylos','GET'],['/api/stylos','PUT'],['/api/stylos/publish','POST']]) {
      const result = await f.request(route, { method, headers: { Cookie: '__Host-colors-session=' + 'x'.repeat(43) } }); assert.equal(result.status, 401);
    }
    assert.equal(f.store.working().revision, '0');
  } finally { f.close(); }
});

test('real OIDC code + PKCE validates signed tokens, limits access to the owner and rejects replay', async () => {
  for (const options of [{}, { subject: 'other' }, { badState: true }, { badNonce: true }, { badSignature: true }, { badAudience: true }]) {
    const f = fixture(options); try {
      const login = await f.login(); assert.equal(login.response.status, options.subject ? 403 : Object.keys(options).length ? 400 : 303);
      if (login.cookie) {
        const session = await f.request('/api/session', { headers: { Cookie: login.cookie } });
        const data = await session.json(); assert.equal(data.user.name, 'Owner'); assert(data.csrf);
        assert.equal(session.headers.get('access-control-allow-origin'), null);
        assert(login.response.headers.getSetCookie().some(value => /HttpOnly; Secure; SameSite=Lax/.test(value)));
      }
      assert.equal((await f.request(login.callback, { headers: { Cookie: login.loginCookie } })).status, 400);
    } finally { f.close(); }
  }
});

test('a verified owner can save, reopen and publish; drafts persist across restarts and do not publish implicitly', async () => {
  const f = fixture(); try {
    const { cookie } = await f.login(); const session = await (await f.request('/api/session', { headers: { Cookie: cookie } })).json();
    const headers = { Cookie: cookie, Origin: origin, 'X-CSRF-Token': session.csrf, 'Content-Type': 'application/json', 'If-Match': '0' };
    for (const modified of [{ Origin: 'https://other.example' }, { 'X-CSRF-Token': 'wrong' }, { Origin: '' }]) assert.equal((await f.request('/api/stylos', { method: 'PUT', headers: { ...headers, ...modified }, body: JSON.stringify(f.patch) })).status, 403);
    const response = await f.request('/api/stylos', { method: 'PUT', headers, body: JSON.stringify(f.patch) }); assert.equal(response.status, 200);
    const saved = await response.json(); assert.notEqual(saved.revision, '0');
    assert.equal((await f.request('/api/stylos', { headers: { Cookie: cookie } })).status, 200);
    assert.equal(createStore(f.directory, snapshot).working().revision, saved.revision);
    assert.deepEqual(f.store.published().palette, snapshot.palette);
    assert(readdirSync(path.join(f.directory, 'projects', 'stylos', 'history')).length > 0);
    const publish = await f.request('/api/stylos/publish', { method: 'POST', headers: { ...headers, 'If-Match': saved.revision } }); assert.equal(publish.status, 200);
    const published = await (await f.request('/stylos-colors.figma.json')).json();
    assert.equal(published.palette['indigo/700'].light, '#123456'); assert.equal(published.basePalette['indigo/700'].light, snapshot.palette['indigo/700'].light);
    assert.equal((await f.request('/auth/logout', { method: 'POST', headers })).status, 200);
    assert.equal((await f.request('/api/stylos', { headers: { Cookie: cookie } })).status, 401);
  } finally { f.close(); }
});

test('a saved draft keeps role and scale edits, publishes them and refuses a binding that does not hold', async () => {
  const f = fixture(); try {
    const { cookie } = await f.login(); const session = await (await f.request('/api/session', { headers: { Cookie: cookie } })).json();
    const headers = { Cookie: cookie, Origin: origin, 'X-CSRF-Token': session.csrf, 'Content-Type': 'application/json', 'If-Match': '0' };
    const assignments = assignScale(snapshot, assignRole(snapshot, noAssignments(), 'text/base', 'light', 'palette/indigo/700'), 'text/special/{hue}', 'light', 'palette/{hue}/800');
    const patch = exportChanges(snapshot, createDraft(snapshot), {}, assignments);
    const invalid = { ...patch, scale: [{ ...patch.scale[0], after: 'palette/slate/800' }] };
    assert.equal((await f.request('/api/stylos', { method: 'PUT', headers, body: JSON.stringify(invalid) })).status, 400);
    const response = await f.request('/api/stylos', { method: 'PUT', headers, body: JSON.stringify(patch) }); assert.equal(response.status, 200);
    const saved = await response.json(); assert.deepEqual(saved.draft.roles, patch.roles); assert.deepEqual(saved.draft.scale, patch.scale);
    assert.equal((await f.request('/api/stylos/publish', { method: 'POST', headers: { ...headers, 'If-Match': saved.revision } })).status, 200);
    const published = await (await f.request('/stylos-colors.figma.json')).json();
    assert.equal(published.roles.find(role => role.path === 'text/base').ref.light, 'palette/indigo/700');
    assert.equal(published.roles.find(role => role.path === 'text/special/violet').ref.light, 'palette/violet/800');
  } finally { f.close(); }
});

test('concurrent saves, stale sources, invalid coordinates and oversized bodies cannot overwrite newer work', async () => {
  const f = fixture(); try {
    const { cookie } = await f.login(); const session = await (await f.request('/api/session', { headers: { Cookie: cookie } })).json();
    const headers = { Cookie: cookie, Origin: origin, 'X-CSRF-Token': session.csrf, 'Content-Type': 'application/json', 'If-Match': '0' };
    for (const invalid of [{ ...f.patch, base: 'stale' }, { ...f.patch, coordinates: { 'light:indigo/700': { space: 'oklch', lch: [0, 0, 0] } } }]) assert.equal((await f.request('/api/stylos', { method: 'PUT', headers, body: JSON.stringify(invalid) })).status, 400);
    assert.equal((await f.request('/api/stylos', { method: 'PUT', headers, body: 'x'.repeat(1_048_577) })).status, 413);
    const results = await Promise.all([1,2].map(() => f.request('/api/stylos', { method: 'PUT', headers, body: JSON.stringify(f.patch) })));
    assert.deepEqual(results.map(r => r.status).sort(), [200,409]);
    const revision = f.store.working().revision;
    assert.equal((await f.request('/api/stylos/publish', { method: 'POST', headers })).status, 409);
    assert.equal(f.store.working().revision, revision);
    f.clock.now += 8 * 3600000;
    assert.equal((await f.request('/api/stylos', { headers: { Cookie: cookie } })).status, 401);
  } finally { f.close(); }
});
