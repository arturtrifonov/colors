import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fixture, owner, snapshot } from './lib/colors-server-fixture.mjs';
import { createStore } from '../apps/colors-server/store.mjs';
import { SHARED, setColor } from '../apps/colors/src/project.mjs';
import { projectFromSnapshot } from '../apps/colors/src/stylos-project.mjs';
import { createDraft, exportChanges, importAssignments, importChanges } from '../apps/colors/src/model.mjs';
import { createFigmaBundle } from '../apps/colors/src/figma-bundle.mjs';

const project = name => ({
  format: 'colors-project', version: 1, name,
  themes: [{ id: 'day', name: 'Day' }, { id: 'night', name: 'Night' }],
  palette: { themed: false, groups: [{ id: 'gray', kind: 'ramp', members: ['gray/1', 'gray/2'] }], colors: { 'gray/1': { values: { [SHARED]: '#eeeeee' } }, 'gray/2': { values: { [SHARED]: '#222222' } } } },
  roles: { 'bg/canvas': { bindings: { day: { palette: 'gray/1' }, night: { palette: 'gray/2' } } } },
  rules: [],
});
const body = value => JSON.stringify(value);

test('the owner keeps projects on the server: create, draft, save against a revision, history, publish, delete', async () => {
  const f = fixture(); try {
    const me = await owner(f);
    const created = await f.request('/api/projects', { method: 'POST', headers: me.write, body: body(project('Alpha')) });
    assert.equal(created.status, 201);
    const alpha = await created.json();
    assert.equal(alpha.sequence, 1); assert.equal(alpha.draft, null); assert.equal(alpha.subject, undefined, 'who saved it stays on the server');
    const list = await (await f.request('/api/projects', { headers: me.read })).json();
    assert.deepEqual(list.map(item => [item.name, item.stylos]), [['Alpha', false], ['Stylos', true]], 'the Stylos records are a project too');

    const edited = setColor(alpha.saved, 'gray/1', SHARED, '#ffffff');
    assert.equal((await f.request(`/api/projects/${alpha.id}/draft`, { method: 'PUT', headers: me.write, body: body({ draft: edited }) })).status, 200);
    assert.deepEqual((await (await f.request(`/api/projects/${alpha.id}`, { headers: me.read })).json()).draft, edited, 'the draft follows the owner to any device');

    assert.equal((await f.request(`/api/projects/${alpha.id}`, { method: 'PUT', headers: me.write, body: body(edited) })).status, 428);
    const saves = await Promise.all([1, 2].map(() => f.request(`/api/projects/${alpha.id}`, { method: 'PUT', headers: { ...me.write, 'If-Match': alpha.revision }, body: body(edited) })));
    assert.deepEqual(saves.map(result => result.status).sort(), [200, 409], 'two saves of one revision cannot both win');
    const saved = await saves.find(result => result.status === 200).json();
    assert.equal(saved.sequence, 2); assert.equal(saved.draft, null);
    const history = await (await f.request(`/api/projects/${alpha.id}/history`, { headers: me.read })).json();
    assert.deepEqual(history.map(item => item.sequence), [2, 1]);
    assert.deepEqual(await (await f.request(`/api/projects/${alpha.id}/revisions/${alpha.revision}`, { headers: me.read })).json(), alpha.saved);

    assert.equal((await f.request(`/projects/${alpha.id}.json`)).status, 404, 'nothing is public before it is published');
    const publish = await f.request(`/api/projects/${alpha.id}/publish`, { method: 'POST', headers: { ...me.write, 'If-Match': saved.revision } });
    assert.equal(publish.status, 200);
    assert.equal((await publish.json()).published.revision, saved.revision);
    await f.request(`/api/projects/${alpha.id}/draft`, { method: 'PUT', headers: me.write, body: body({ draft: setColor(edited, 'gray/2', SHARED, '#000000') }) });
    const address = await f.request(`/projects/${alpha.id}.json`);
    assert.equal(address.status, 200); assert.equal(address.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await address.json(), edited, 'the address serves the published revision, never the draft');
    const figmaAddress = await f.request(`/projects/${alpha.id}.figma.json`);
    assert.equal(figmaAddress.headers.get('access-control-allow-origin'), '*');
    const transfer = await figmaAddress.json();
    assert.equal(transfer.format, 'colors-figma-transfer', 'the Figma plugin reads the published revision as a transfer');
    assert.equal(transfer.project.id, alpha.id);
    assert.equal((await f.request(`/projects/${alpha.id}.figma.json`, { method: 'POST' })).status !== 200, true);

    assert.equal((await f.request(`/api/projects/${alpha.id}`, { method: 'DELETE', headers: { ...me.write, 'If-Match': alpha.revision } })).status, 409);
    assert.equal((await f.request(`/api/projects/${alpha.id}`, { method: 'DELETE', headers: { ...me.write, 'If-Match': saved.revision } })).status, 200);
    assert.equal((await f.request(`/api/projects/${alpha.id}`, { headers: me.read })).status, 404);
    assert.equal((await f.request(`/projects/${alpha.id}.json`)).status, 404);
    assert.equal((await f.request('/api/projects/stylos', { method: 'DELETE', headers: { ...me.write, 'If-Match': '0' } })).status, 400, 'Stylos cannot be deleted');
  } finally { f.close(); }
});

test('guests and forged requests reach no project but a published one', async () => {
  const f = fixture(); try {
    const me = await owner(f);
    const alpha = await (await f.request('/api/projects', { method: 'POST', headers: me.write, body: body(project('Alpha')) })).json();
    for (const [route, method] of [['/api/projects', 'GET'], ['/api/projects', 'POST'], [`/api/projects/${alpha.id}`, 'GET'], [`/api/projects/${alpha.id}`, 'PUT'],
      [`/api/projects/${alpha.id}/draft`, 'PUT'], [`/api/projects/${alpha.id}/history`, 'GET'], [`/api/projects/${alpha.id}/publish`, 'POST'], [`/api/projects/${alpha.id}`, 'DELETE']]) {
      assert.equal((await f.request(route, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : '{}' })).status, 401, `${method} ${route}`);
    }
    assert.equal((await f.request('/api/projects', { method: 'POST', headers: { ...me.write, 'X-CSRF-Token': 'wrong' }, body: body(project('X')) })).status, 403);
    assert.equal((await f.request('/api/projects', { method: 'POST', headers: { ...me.write, Origin: 'https://other.example' }, body: body(project('X')) })).status, 403);
    for (const route of ['/api/projects/..%2Fworking', '/api/projects/not-an-id', '/projects/..%2Fworking.json']) assert.equal((await f.request(route, { headers: me.read })).status, 404, route);
    const broken = { ...project('Broken'), roles: { a: { bindings: { [SHARED]: { palette: 'nowhere' } } } } };
    assert.equal((await f.request('/api/projects', { method: 'POST', headers: me.write, body: body(broken) })).status, 400);
    assert.equal((await f.request(`/api/projects/${alpha.id}/draft`, { method: 'PUT', headers: me.write, body: body({ draft: broken }) })).status, 400);
  } finally { f.close(); }
});

test('the Stylos project stays a Stylos draft, and the Stylos routes read and write it', async () => {
  const f = fixture(); try {
    const me = await owner(f);
    const stylos = await (await f.request('/api/projects/stylos', { headers: me.read })).json();
    assert.equal(stylos.revision, '0');
    const added = structuredClone(stylos.saved);
    added.roles['text/new'] = { bindings: { [SHARED]: { palette: 'slate/50' } } };
    assert.equal((await f.request('/api/projects/stylos', { method: 'PUT', headers: { ...me.write, 'If-Match': '0' }, body: body(added) })).status, 400, 'a role Stylos does not have is refused');
    const edited = setColor(stylos.saved, 'indigo/700', 'light', '#123456');
    const saved = await (await f.request('/api/projects/stylos', { method: 'PUT', headers: { ...me.write, 'If-Match': '0' }, body: body(edited) })).json();
    const working = await (await f.request('/api/stylos', { headers: me.read })).json();
    assert.equal(working.revision, saved.revision, 'the Stylos route reads the project');
    assert.equal(importChanges(snapshot, working.draft)['indigo/700'].light, '#123456');
    await f.request('/api/stylos/publish', { method: 'POST', headers: { ...me.write, 'If-Match': saved.revision } });
    assert.equal((await (await f.request('/stylos-colors.figma.json')).json()).palette['indigo/700'].light, '#123456');
    assert.equal((await (await f.request('/projects/stylos.json')).json()).palette.colors['indigo/700'].values.light, '#123456');
  } finally { f.close(); }
});

/** The records the single-instance server wrote. */
function legacy(directory, { stale = false, savedAgain = false } = {}) {
  const draftOf = color => { const palette = createDraft(snapshot); palette['indigo/700'].light = color; return exportChanges(snapshot, palette); };
  const published = draftOf('#111111');
  const palette = importChanges(snapshot, published);
  const bundle = createFigmaBundle(snapshot, palette, {}, importAssignments(snapshot, published, palette));
  if (stale) bundle.source.fingerprint = 'older';
  writeFileSync(path.join(directory, 'working.json'), body({ schemaVersion: 1, revision: savedAgain ? 'b'.repeat(8) + '-0000-4000-8000-000000000002' : 'a'.repeat(8) + '-0000-4000-8000-000000000001',
    updatedAt: '2026-12-01T00:00:00.000Z', subject: 'owner', draft: savedAgain ? draftOf('#222222') : published }));
  writeFileSync(path.join(directory, 'published.json'), body({ schemaVersion: 1, revision: 'c'.repeat(8) + '-0000-4000-8000-000000000003', workingRevision: 'a'.repeat(8) + '-0000-4000-8000-000000000001',
    updatedAt: '2026-12-02T00:00:00.000Z', subject: 'owner', draft: published, bundle }));
}

test('the single-instance Stylos records move into the Stylos project and stay in place', async () => {
  for (const savedAgain of [false, true]) {
    const directory = mkdtempSync(path.join(tmpdir(), 'stylos-legacy-'));
    legacy(directory, { savedAgain });
    const before = readFileSync(path.join(directory, 'working.json'), 'utf8');
    const f = fixture({ directory }); try {
      const me = await owner(f);
      const working = await (await f.request('/api/stylos', { headers: me.read })).json();
      assert.equal(importChanges(snapshot, working.draft)['indigo/700'].light, savedAgain ? '#222222' : '#111111', 'the working copy moves in');
      assert.equal((await (await f.request('/stylos-colors.figma.json')).json()).palette['indigo/700'].light, '#111111', 'the plugin keeps reading what was published');
      const stylos = await (await f.request('/api/projects/stylos', { headers: me.read })).json();
      assert.equal(stylos.published.revision, 'a'.repeat(8) + '-0000-4000-8000-000000000001');
      assert.equal(readFileSync(path.join(directory, 'working.json'), 'utf8'), before, 'the old records stay as a backup');
    } finally { f.close(); }
  }
  const directory = mkdtempSync(path.join(tmpdir(), 'stylos-legacy-'));
  legacy(directory, { stale: true });
  const f = fixture({ directory }); try {
    assert.equal((await f.request('/stylos-colors.figma.json')).status, 409, 'a publication made against older tokens is not replaced by the canonical palette');
  } finally { f.close(); }
});

test('a Stylos working copy made against older tokens stays readable and replaceable, but is not published', async () => {
  // Moved in from the single-instance records.
  const directory = mkdtempSync(path.join(tmpdir(), 'stylos-legacy-'));
  legacy(directory);
  const old = JSON.parse(readFileSync(path.join(directory, 'working.json'), 'utf8'));
  writeFileSync(path.join(directory, 'working.json'), body({ ...old, draft: { ...old.draft, base: 'older' } }));
  const f = fixture({ directory }); try {
    const me = await owner(f);
    const working = await (await f.request('/api/stylos', { headers: me.read })).json();
    assert.equal(working.revision, old.revision, 'the saved revision is kept');
    assert.equal(working.draft.base, 'older', 'the draft is served as saved, for review');
    assert.equal((await f.request('/api/stylos/publish', { method: 'POST', headers: { ...me.write, 'If-Match': working.revision } })).status, 409, 'not published before review');
    const saved = await f.request('/api/stylos', { method: 'PUT', headers: { ...me.write, 'If-Match': working.revision }, body: JSON.stringify(f.patch) });
    assert.equal(saved.status, 200, 'a reviewed draft replaces it');
    assert.equal((await f.request('/api/stylos/publish', { method: 'POST', headers: { ...me.write, 'If-Match': (await saved.json()).revision } })).status, 200);
  } finally { f.close(); }

  // Saved here, then the canonical tokens change.
  const g = fixture(); try {
    const first = g.store.save(g.patch, g.store.working().revision, 'owner');
    const later = createStore(g.directory, { ...snapshot, fingerprint: 'newer' });
    const working = later.working();
    assert.equal(working.revision, first.revision);
    assert.equal(working.draft.base, snapshot.fingerprint, 'the draft is served as saved, for review');
    assert.throws(() => later.publish(working.revision, 'owner'), { status: 409 });
  } finally { g.close(); }
});

test('the canonical Stylos project is the snapshot as a project', () => {
  const f = fixture(); try { assert.deepEqual(f.store.projects.open('stylos').saved, projectFromSnapshot(snapshot)); } finally { f.close(); }
});
