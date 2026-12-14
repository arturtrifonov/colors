import test from 'node:test'
import assert from 'node:assert/strict'
import { BROWSER_HISTORY, StoreConflict, createBrowserStore, memoryKeyValue, migrateSingleProject } from '../apps/colors/src/storage.mjs'
import { SHARED, setColor } from '../apps/colors/src/project.mjs'

/** @param {string} name */
const project = name => ({
  format: 'colors-project', version: 1, name,
  themes: [{ id: 'day', name: 'Day' }, { id: 'night', name: 'Night' }],
  palette: { themed: false, groups: [{ id: 'gray', kind: 'ramp', members: ['gray/1', 'gray/2'] }], colors: { 'gray/1': { values: { [SHARED]: '#eeeeee' } }, 'gray/2': { values: { [SHARED]: '#222222' } } } },
  roles: { 'bg/canvas': { bindings: { day: { palette: 'gray/1' }, night: { palette: 'gray/2' } } } },
  rules: [],
})
/** @param {Map<string,string>} map */
const storage = map => /** @type {Storage} */ ({ getItem: key => map.get(key) ?? null, setItem: (key, value) => { map.set(key, value) }, removeItem: key => { map.delete(key) } })

test('a browser store keeps several projects, each with its draft and revisions', async () => {
  const store = createBrowserStore(memoryKeyValue())
  const alpha = await store.create(project('Alpha'))
  const beta = await store.create(project('Beta'))
  assert.deepEqual((await store.list()).map(item => item.name), ['Alpha', 'Beta'])
  assert.notEqual(alpha.id, beta.id)

  const edited = setColor(alpha.saved, 'gray/1', SHARED, '#ffffff')
  await store.keepDraft(alpha.id, edited)
  assert.equal((await store.list()).find(item => item.id === alpha.id)?.drafted, true)
  assert.deepEqual((await store.open(beta.id)).draft, null, 'one project’s draft is its own')

  const saved = await store.save(alpha.id, edited, alpha.revision)
  assert.notEqual(saved.revision, alpha.revision)
  assert.deepEqual(saved.saved, edited)
  assert.equal(saved.draft, null, 'saving turns the draft into the revision')
  const history = await store.history(alpha.id)
  assert.deepEqual(history.map(item => item.revision), [saved.revision, alpha.revision], 'newest first')
  assert.deepEqual(await store.revision(alpha.id, alpha.revision), alpha.saved)

  await assert.rejects(store.save(alpha.id, edited, alpha.revision), StoreConflict, 'a save against an old revision is refused')

  const renamed = { ...edited, name: 'Alpha 2' }
  assert.equal((await store.save(alpha.id, renamed, saved.revision)).name, 'Alpha 2')

  await store.remove(alpha.id)
  assert.deepEqual((await store.list()).map(item => item.name), ['Beta'])
  assert.deepEqual(await store.history(alpha.id), [])
  await assert.rejects(store.open(alpha.id), /no longer kept/)
})

test('a browser store refuses a project that is not one, and keeps a bounded history', async () => {
  const store = createBrowserStore(memoryKeyValue())
  await assert.rejects(store.create({ ...project('X'), roles: { a: { bindings: { [SHARED]: { palette: 'nowhere' } } } } }), /nowhere/)
  await assert.rejects(store.create(project(' ')), /name/)
  let record = await store.create(project('Long'))
  for (let index = 0; index < BROWSER_HISTORY + 3; index++) {
    record = await store.save(record.id, setColor(record.saved, 'gray/1', SHARED, `#${String(index).padStart(6, '0')}`), record.revision)
  }
  const history = await store.history(record.id)
  assert.equal(history.length, BROWSER_HISTORY)
  assert.equal(history[0].revision, record.revision, 'the newest revisions are the ones kept')
})

test('the single project of step 1 moves into the store with its unsaved edits', async () => {
  const store = createBrowserStore(memoryKeyValue())
  const base = project('Kept')
  const edited = setColor(base, 'gray/2', SHARED, '#000000')
  const local = new Map([['colors.project.v1', JSON.stringify({ base, project: edited })]])
  const moved = await migrateSingleProject(store, storage(local))
  assert.deepEqual(moved?.saved, base)
  assert.deepEqual(moved?.draft, edited)
  assert.equal(local.has('colors.project.v1'), false)
  assert.equal(await migrateSingleProject(store, storage(local)), null, 'it moves once')

  const brief = createBrowserStore(memoryKeyValue(), { lasting: false })
  const waiting = new Map([['colors.project.v1', JSON.stringify({ base, project: base })]])
  assert.equal(await migrateSingleProject(brief, storage(waiting)), null)
  assert.equal(waiting.has('colors.project.v1'), true, 'a store that ends with the page does not take it')

  const broken = new Map([['colors.project.v1', '{"base": 1}']])
  assert.equal(await migrateSingleProject(store, storage(broken)), null)
  assert.equal(broken.has('colors.project.v1'), false, 'an unreadable one is dropped, as step 1 did')
})

test('saves and drafts racing each other cannot both win', async () => {
  const store = createBrowserStore(memoryKeyValue())
  const record = await store.create(project('Race'))
  const one = setColor(record.saved, 'gray/1', SHARED, '#111111')
  const two = setColor(record.saved, 'gray/1', SHARED, '#222222')
  const results = await Promise.allSettled([store.save(record.id, one, record.revision), store.save(record.id, two, record.revision)])
  assert.deepEqual(results.map(result => result.status).sort(), ['fulfilled', 'rejected'], 'one save wins and the other is told')
  assert.ok(results.some(result => result.status === 'rejected' && result.reason instanceof StoreConflict))
  assert.deepEqual((await store.history(record.id)).map(item => item.sequence), [2, 1])

  const current = await store.open(record.id)
  const draft = setColor(current.saved, 'gray/2', SHARED, '#333333')
  const [, saved] = await Promise.all([store.keepDraft(record.id, draft), store.save(record.id, draft, current.revision)])
  assert.equal((await store.open(record.id)).revision, saved.revision, 'a draft written beside a save never brings back the older revision')
})
