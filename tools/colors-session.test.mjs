import test from 'node:test'
import assert from 'node:assert/strict'
import { buildColorsSnapshot } from './build-colors-data.mjs'
import { addRamp, addStep, colorValue, diffProjects, setColor } from '../apps/colors/src/project.mjs'
import { assignRole, assignRuleLine, dependentRoles, groupOf, removeAddition, revertColor, revertRole, revertRuleLine } from '../apps/colors/src/session.mjs'
import { SPECIAL, projectFromSnapshot, stylosChangesFromProject } from '../apps/colors/src/stylos-project.mjs'

const snapshot = buildColorsSnapshot(new URL('../', import.meta.url).pathname)
const base = projectFromSnapshot(snapshot)

test('a role moved and moved back is no change, including a shared binding', () => {
  const shared = Object.entries(base.roles).find(([, role]) => role.bindings['*'])[0]
  const target = base.roles[shared].bindings['*'].palette
  let project = assignRole(base, base, shared, 'dark', { palette: 'indigo/700' })
  assert.equal(stylosChangesFromProject(snapshot, project).roles.length, 1)
  project = assignRole(project, base, shared, 'dark', { palette: target })
  assert.deepEqual(project.roles[shared], base.roles[shared], 'the shared form returns, not an explicit dark copy')
  assert.deepEqual(diffProjects(base, project), [])
  project = assignRole(base, base, shared, 'light', { palette: 'indigo/700' })
  assert.deepEqual(revertRole(project, base, shared, 'light'), base)
  assert.deepEqual(revertRole(project, base, shared), base)
})

test('a scale line moved and moved back is no change', () => {
  const template = 'surface/subtle/special/{hue}/default'
  const shared = base.rules[0].lines[template]['*']
  let project = assignRuleLine(base, base, SPECIAL, template, 'dark', '{hue}/100')
  assert.equal(stylosChangesFromProject(snapshot, project).scale.length, 1)
  project = assignRuleLine(project, base, SPECIAL, template, 'dark', shared)
  assert.deepEqual(diffProjects(base, project), [])
  project = assignRuleLine(base, base, SPECIAL, template, 'light', '{hue}/200')
  assert.deepEqual(revertRuleLine(project, base, SPECIAL, template, 'light'), base)
})

test('reverting a colour restores its value; a new one is removed', () => {
  const edited = setColor(base, 'slate/50', 'light', '#ffffff', { space: 'oklch', lch: [100, 0, 0] })
  assert.deepEqual(revertColor(edited, base, 'slate/50', 'light'), base)
  const added = addRamp(base, 'brand', 'teal')
  assert.deepEqual(revertColor(added, base, 'brand/500', 'light'), base, 'a new row goes as a whole')
  const stepped = addStep(base, '150', (group, key) => colorValue(base, `${group}/100`, key))
  assert.deepEqual(revertColor(stepped, base, 'slate/150', 'light'), base, 'a new step goes from every ramp')
})

test('an addition in use cannot be removed, and source colours never can', () => {
  const added = assignRole(addRamp(base, 'brand', 'teal'), base, 'text/base', 'light', { palette: 'brand/700' })
  assert.throws(() => removeAddition(added, base, 'brand/700'), /role or scale line uses this row/)
  assert.throws(() => removeAddition(base, base, 'slate/50'), /Only new rows and steps/)
})

test('the colour a role binds to, and the group of a colour', () => {
  const roles = dependentRoles(base, 'slate/700', 'light').map(role => role.path)
  assert(roles.includes('surface/bold/base/default'))
  assert(dependentRoles(base, 'teal/600', 'light').some(role => role.generated), 'generated special roles count')
  assert.equal(groupOf(base, 'mono/white').kind, 'loose')
})
