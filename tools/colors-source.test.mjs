import test from 'node:test'
import assert from 'node:assert/strict'
import { buildColorsSnapshot } from './build-colors-data.mjs'
import { projectSource, stylosSource } from '../apps/colors/src/source.mjs'
import { setColor } from '../apps/colors/src/project.mjs'
import { exportChanges, createDraft } from '../apps/colors/src/model.mjs'

const snapshot = buildColorsSnapshot(new URL('../', import.meta.url).pathname)

test('a Stylos source keeps Stylos drafts and refuses what they cannot hold', () => {
  const source = stylosSource(snapshot)
  const edited = setColor(source.base, 'slate/50', 'light', '#ffffff')
  const saved = JSON.parse(JSON.stringify(source.serialize(edited)))
  assert.equal(saved.format, 'stylos-color-changes')
  assert.deepEqual(source.restore(saved), edited)
  assert.deepEqual(source.open(exportChanges(snapshot, createDraft(snapshot))), source.base)
  assert.equal(source.open({ format: 'colors-project' }), null, 'a whole project is not a Stylos draft')
  const opacity = structuredClone(source.base)
  opacity.roles['text/base'].opacity = { light: 0.5, dark: 1 }
  assert.throws(() => source.check(opacity), /opacity/)
})

test('a project source keeps the opened project beside the current one', () => {
  const base = structuredClone(stylosSource(snapshot).base)
  base.name = 'Copy'
  delete base.source
  const source = projectSource(base)
  const edited = setColor(base, 'slate/50', 'light', '#ffffff')
  const saved = JSON.parse(JSON.stringify(source.serialize(edited)))
  assert.deepEqual(saved.base, base)
  assert.deepEqual(source.restore(saved), edited)
  assert.deepEqual(source.file(edited), edited, 'Save draft downloads the project itself')
  assert.equal(source.draftName, 'copy.colors.json')
  const literal = structuredClone(edited)
  literal.roles['text/base'].bindings = { '*': { value: '#123456' } }
  assert.doesNotThrow(() => source.check(literal), 'a general project may bind a role to its own value')
  const broken = structuredClone(edited)
  broken.roles['text/base'].bindings = { '*': { palette: 'nowhere/1' } }
  assert.throws(() => source.check(broken), /nowhere\/1/)
  assert.throws(() => projectSource({ format: 'colors-project', version: 1 }), /./)
  const empty = { ...structuredClone(base), palette: { themed: true, groups: [], colors: {} }, roles: { 'text/x': { bindings: { '*': { value: '#000000' } } } }, rules: [] }
  assert.throws(() => projectSource(empty), /at least one colour/, 'a valid project the editor cannot show is refused before it is kept')
  assert.throws(() => source.open(empty), /at least one colour/)
  const editedToEmpty = structuredClone(empty)
  assert.throws(() => source.check(editedToEmpty), /at least one colour/, 'an edit cannot empty the palette either')
})
