import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, origin, owner } from './lib/colors-server-fixture.mjs';
import { createServerStore } from '../apps/colors/src/server-store.mjs';
import { projectSource } from '../apps/colors/src/source.mjs';
import { SHARED, setColor } from '../apps/colors/src/project.mjs';

const project = name => ({
  format: 'colors-project', version: 1, name,
  themes: [{ id: 'day', name: 'Day' }, { id: 'night', name: 'Night' }],
  palette: { themed: false, groups: [{ id: 'gray', kind: 'ramp', members: ['gray/1', 'gray/2'] }], colors: { 'gray/1': { values: { [SHARED]: '#eeeeee' } }, 'gray/2': { values: { [SHARED]: '#222222' } } } },
  roles: { 'bg/canvas': { bindings: { day: { palette: 'gray/1' }, night: { palette: 'gray/2' } } } },
  rules: [],
});

/** The editor's server store, talking to the real server routes as the signed-in owner. */
async function connect(f) {
  const me = await owner(f);
  const csrf = me.write['X-CSRF-Token'];
  return createServerStore({ csrf, base: '', fetch: (route, init = {}) => f.request(route, { ...init, headers: { ...init.headers, Cookie: me.read.Cookie, Origin: origin } }) });
}

test('the server store keeps the ProjectStore contract over the server routes', async () => {
  const f = fixture(); try {
    const store = await connect(f);
    assert.equal(store.kind, 'server');
    assert.deepEqual(await store.list(), [], 'Stylos is the built-in entry, not a listed project');
    const base = project('Alpha');
    const edited = setColor(base, 'gray/1', SHARED, '#ffffff');
    const record = await store.create(base, edited);
    assert.deepEqual(record.draft, edited, 'a copy keeps its unsaved changes as its draft');
    assert.deepEqual((await store.list()).map(item => [item.name, item.drafted]), [['Alpha', true]]);

    const source = projectSource(await store.open(record.id), store);
    assert.deepEqual(source.restore(), edited);
    await source.keep(base, false);
    await source.settled();
    assert.equal((await store.open(record.id)).draft, null);

    const saved = await store.save(record.id, edited, record.revision);
    await assert.rejects(store.save(record.id, edited, record.revision), /saved elsewhere/);
    assert.deepEqual((await store.history(record.id)).map(item => item.revision), [saved.revision, record.revision]);
    assert.deepEqual(await store.revision(record.id, record.revision), base);

    const published = await store.publish(record.id, saved.revision);
    assert.equal(published.published?.revision, saved.revision);
    assert.deepEqual(await (await f.request(store.address(record.id))).json(), edited);

    await store.remove(record.id, saved.revision);
    assert.deepEqual(await store.list(), []);
    await assert.rejects(store.open(record.id), /No such project/);
  } finally { f.close(); }
});
