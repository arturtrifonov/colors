import test from 'node:test'
import assert from 'node:assert/strict'
import { stylosSnapshot } from './stylos-snapshot.mjs'
import { STYLOS_STORAGE, projectSource, stylosSource } from '../apps/colors/src/source.mjs'
import { createBrowserStore, memoryKeyValue } from '../apps/colors/src/storage.mjs'
import { setColor } from '../apps/colors/src/project.mjs'
import { exportChanges, createDraft } from '../apps/colors/src/model.mjs'

const snapshot = stylosSnapshot()
/** Browser storage for the Stylos draft, which Node does not have. */
const local = new Map()
globalThis.localStorage = /** @type {Storage} */ ({
  getItem: key => local.get(key) ?? null, setItem: (key, value) => { local.set(key, String(value)) }, removeItem: key => { local.delete(key) },
})

test('a Stylos source keeps Stylos drafts and refuses what they cannot hold', () => {
  const source = stylosSource(snapshot)
  const edited = setColor(source.base, 'slate/50', 'light', '#ffffff')
  source.keep(edited, true)
  assert.equal(JSON.parse(local.get(STYLOS_STORAGE)).format, 'stylos-color-changes')
  assert.deepEqual(source.restore(), edited)
  source.keep(source.base, false)
  assert.equal(local.has(STYLOS_STORAGE), false, 'an unedited draft is not kept')
  assert.deepEqual(source.restore(), source.base)
  assert.deepEqual(source.open(exportChanges(snapshot, createDraft(snapshot))), source.base)
  assert.equal(source.open({ format: 'colors-project' }), null, 'a whole project is not a Stylos draft')
  const opacity = structuredClone(source.base)
  opacity.roles['text/base'].opacity = { light: 0.5, dark: 1 }
  assert.throws(() => source.check(opacity), /opacity/)
})

function copyOfStylos() {
  const base = structuredClone(stylosSource(snapshot).base)
  base.name = 'Copy'
  delete base.source
  return base
}

test('a project source keeps its draft in the store beside the saved revision, the latest write last', async () => {
  const store = createBrowserStore(memoryKeyValue())
  const base = copyOfStylos()
  const record = await store.create(base)
  const source = projectSource(record, store)
  assert.deepEqual(source.restore(), base)
  const first = setColor(base, 'slate/50', 'light', '#ffffff')
  const second = setColor(first, 'slate/50', 'light', '#fefefe')
  void source.keep(first, true)
  void source.keep(second, true)
  await source.settled()
  const kept = await store.open(record.id)
  assert.deepEqual(kept.draft, second)
  assert.deepEqual(kept.saved, base, 'keeping a draft does not save a revision')
  assert.deepEqual(projectSource(kept, store).restore(), second)
  await source.keep(base, false)
  assert.equal((await store.open(record.id)).draft, null, 'an unedited draft is not kept')
  assert.deepEqual(source.file(second), second, 'Download holds the project itself')
  assert.equal(source.draftName, 'copy.colors.json')
})

test('a project source checks what the editor can show', async () => {
  const store = createBrowserStore(memoryKeyValue())
  const base = copyOfStylos()
  const source = projectSource(await store.create(base), store)
  const literal = structuredClone(base)
  literal.roles['text/base'].bindings = { '*': { value: '#123456' } }
  assert.throws(() => source.check(literal), /palette-only/, 'a copy of Stylos keeps its rule that roles bind to palette steps')
  literal.rules = literal.rules.filter(rule => rule.type !== 'palette-only')
  assert.doesNotThrow(() => source.check(literal), 'a general project without that rule may bind a role to its own value')
  const broken = structuredClone(base)
  broken.roles['text/base'].bindings = { '*': { palette: 'nowhere/1' } }
  assert.throws(() => source.check(broken), /nowhere\/1/)
  const empty = { ...structuredClone(base), palette: { themed: true, groups: [], colors: {} }, roles: { 'text/x': { bindings: { '*': { value: '#000000' } } } }, rules: [] }
  const emptyRecord = await store.create(empty)
  assert.throws(() => projectSource(emptyRecord, store), /at least one colour/, 'a valid project the editor cannot show does not open')
  assert.throws(() => source.open(empty), /at least one colour/)
  assert.throws(() => source.check(empty), /at least one colour/, 'an edit cannot empty the palette either')
  const unreadable = await store.create(base, empty)
  assert.throws(() => projectSource(unreadable, store).restore(), /at least one colour/, 'a kept draft that no longer opens is reported, not dropped')
  assert.match(projectSource(unreadable, store).stored(), /"groups": \[\]/)
})
