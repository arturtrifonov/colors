import test from 'node:test'
import assert from 'node:assert/strict'
import { stylosSnapshot } from './stylos-snapshot.mjs'
import { addHue, addStep as addStylosStep, assignRole, assignScale, createDraft, exportChanges, noAssignments, resolveRole as resolveStylosRole, withDraftRoles } from '../apps/colors/src/model.mjs'
import {
  SHARED, addRamp, addStep, allRoles, bindRole, colorValue, diffProjects, removeColors, resolveRole, setColor, setRuleLine, validateProject,
} from '../apps/colors/src/project.mjs'
import { SPECIAL, projectFromSnapshot, projectFromStylosChanges, stylosChangesFromProject } from '../apps/colors/src/stylos-project.mjs'

const snapshot = stylosSnapshot()
const stylos = projectFromSnapshot(snapshot)

test('Stylos reads in as a valid project with its special scale as a rule', () => {
  assert.deepEqual(validateProject(stylos), { errors: [], warnings: [] })
  assert.deepEqual(stylos.themes.map(theme => theme.id), ['light', 'dark'])
  assert.equal(stylos.palette.groups.find(group => group.id === 'mono').kind, 'loose')
  assert.equal(stylos.palette.groups.filter(group => group.kind === 'ramp').length, 22)
  assert.equal(stylos.rules[0].id, SPECIAL)
  assert.equal(Object.keys(stylos.rules[0].lines).length, 11)
  const roles = allRoles(stylos)
  assert.equal(roles.get('background/base').kind, 'background', 'Stylos backgrounds are shown as backgrounds')
  assert.deepEqual(['surface/bold/special/blue/default', 'text/special/blue', 'border/special/blue', 'background/special/blue'].map(path => roles.get(path)?.kind), ['surface', 'text', 'border', 'background'],
    'the special roles preview by the kind of their line, from its area')
  assert.equal(Object.keys(stylos.roles).length, snapshot.roles.filter(role => !role.generated).length)
})

test('every Stylos role resolves to the colour, opacity and step the current model gives', () => {
  const roles = allRoles(stylos)
  assert.equal(roles.size, snapshot.roles.length)
  for (const role of snapshot.roles) for (const mode of ['light', 'dark']) {
    const expected = resolveStylosRole(snapshot, snapshot.palette, role.path, mode)
    const actual = resolveRole(stylos, role.path, mode, roles)
    assert.equal(actual.hex, expected.value.toLowerCase(), `${role.path} ${mode}`)
    assert.equal(actual.alpha, expected.alpha, `${role.path} ${mode}`)
    assert.equal(`palette/${actual.palette}`, expected.ref, `${role.path} ${mode}`)
    assert.equal(Boolean(actual.generated), Boolean(role.generated))
  }
})

test('an unedited Stylos project is an empty Stylos draft', () => {
  const changes = stylosChangesFromProject(snapshot, stylos)
  assert.deepEqual([changes.changes, changes.roles, changes.scale, changes.coordinates], [[], [], [], {}])
  assert.equal(changes.base, snapshot.fingerprint)
})

test('project edits produce the same Stylos draft as the current model', () => {
  const point = { space: 'oklch', lch: [50, 0.1, 250] }
  let project = setColor(stylos, 'indigo/700', 'dark', '#123456', point)
  project = bindRole(project, 'text/base', 'dark', { palette: 'indigo/700' })
  project = setRuleLine(project, SPECIAL, 'surface/bold/special/{hue}/default', 'light', '{hue}/500')
  project = addRamp(project, 'brand', 'indigo')
  project = addStep(project, '150', (group, key) => colorValue(project, `${group}/100`, key))

  let palette = createDraft(snapshot)
  palette['indigo/700'] = { ...palette['indigo/700'], dark: '#123456' }
  palette = addHue(palette, 'brand', 'indigo')
  palette = addStylosStep(palette, '150', (hue, mode) => palette[`${hue}/100`][mode])
  let assignments = assignRole(snapshot, noAssignments(), 'text/base', 'dark', 'palette/indigo/700')
  assignments = assignScale(snapshot, assignments, 'surface/bold/special/{hue}/default', 'light', 'palette/{hue}/500')
  const coordinates = { 'dark:indigo/700': point, 'dark:brand/700': point }
  const expected = exportChanges(snapshot, palette, coordinates, assignments)

  const actual = stylosChangesFromProject(snapshot, project)
  const sorted = list => [...list].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  assert.deepEqual(sorted(actual.changes), sorted(expected.changes))
  assert.deepEqual(actual.roles, expected.roles)
  assert.deepEqual(actual.scale, expected.scale)
  assert.deepEqual(actual.coordinates, expected.coordinates)
  assert.deepEqual(validateProject(project).errors, [])
  const brand = allRoles(project).get('text/special/brand')
  assert(brand, 'a new ramp joins the special family')
  assert.equal(resolveRole(project, 'surface/bold/special/brand/default', 'light').palette, 'brand/500')
  const generated = withDraftRoles(snapshot, palette, assignments).roles.find(role => role.path === 'surface/bold/special/brand/default')
  assert.equal(generated.ref.light, 'palette/brand/500')
})

test('a Stylos draft opens as a project and saves back unchanged', () => {
  let palette = addHue(createDraft(snapshot), 'brand', 'teal')
  palette['brand/500'] = { ...palette['brand/500'], light: '#0a7b6c' }
  let assignments = assignRole(snapshot, noAssignments(), 'border/primary', 'light', 'palette/brand/500')
  assignments = assignScale(snapshot, assignments, 'text/special/{hue}', 'dark', 'palette/{hue}/700')
  const draft = exportChanges(snapshot, palette, { 'light:brand/500': { space: 'cielch', lch: [45, 40, 180] } }, assignments)
  const project = projectFromStylosChanges(snapshot, JSON.parse(JSON.stringify(draft)))
  assert.deepEqual(validateProject(project).errors, [])
  const again = stylosChangesFromProject(snapshot, project)
  const sorted = list => [...list].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  assert.deepEqual(sorted(again.changes), sorted(draft.changes))
  assert.deepEqual([again.roles, again.scale, again.coordinates], [draft.roles, draft.scale, draft.coordinates])
})

test('Stylos invariants are rules of its project, and the adapter still enforces them', () => {
  const broken = setRuleLine(stylos, SPECIAL, 'text/special/{hue}', 'light', 'slate/700')
  assert.deepEqual(validateProject(broken).errors, ['text/special/{hue} (light) must keep its own hue: rule special.'], 'Stylos carries FND-COLOR-08 as fixedLines')
  const loose = structuredClone(broken)
  delete loose.rules[0].fixedLines
  assert.deepEqual(validateProject(loose).errors, [], 'without fixedLines a hue family may name a fixed colour')
  assert.throws(() => stylosChangesFromProject(snapshot, broken), /must keep its own hue/)
  const literal = bindRole(stylos, 'text/base', 'light', { value: '#000000' })
  assert(validateProject(literal).errors.some(error => error.includes('must be bound to a palette step: rule palette-only')))
  assert.throws(() => stylosChangesFromProject(snapshot, literal), /palette step/)
  const unevenSteps = structuredClone(stylos)
  unevenSteps.palette.groups[0].members.pop()
  delete unevenSteps.palette.colors['slate/975']
  assert(validateProject(unevenSteps).errors.some(error => error.includes('different steps')), 'same-steps makes uneven ramps an error')
  const legacy = structuredClone(stylos)
  legacy.rules = legacy.rules.filter(rule => rule.type === 'hue-family')
  delete legacy.rules[0].fixedLines
  delete legacy.figma
  assert.doesNotThrow(() => stylosChangesFromProject(snapshot, legacy), 'a Stylos project kept before its checks were rules still reads')
  const altered = structuredClone(stylos)
  altered.rules = altered.rules.filter(rule => rule.type !== 'same-steps')
  assert.doesNotThrow(() => stylosChangesFromProject(snapshot, altered))
  altered.rules.push({ id: 'extra', type: 'palette-only' })
  assert.throws(() => stylosChangesFromProject(snapshot, altered), /cannot change its rules/)
})

test('a Stylos draft refuses what it cannot record instead of dropping it', () => {
  const edit = change => { const project = structuredClone(stylos); change(project); return project }
  const cases = [
    [p => { p.roles['text/base'].opacity = { light: 0.2, dark: 1 } }, /opacity/],
    [p => { p.palette.colors['slate/50'].alpha = 0.5 }, /opaque/],
    [p => { p.roles['text/new'] = { bindings: { '*': { palette: 'slate/50' } } } }, /add a role/],
    [p => { delete p.rules[0].lines['text/special/{hue}'] }, /special scale lines/],
    [p => { p.rules[0].exclude.push('slate') }, /excludes/],
    [p => { p.roles['text/base'].description = 'Body text.' }, /descriptions or kinds/],
    [p => { p.roles['text/base'].kind = 'surface' }, /descriptions or kinds/],
    [p => { p.palette.colors['slate/50'].description = 'Page.' }, /colour descriptions/],
    [p => { p.rules[0].kinds = { 'text/special/{hue}': 'text' } }, /kinds of special scale lines/],
  ]
  for (const [change, message] of cases) assert.throws(() => stylosChangesFromProject(snapshot, edit(change)), message)

})

test('every modelled property is a change, including removals', () => {
  const edit = change => { const project = structuredClone(stylos); change(project); return project }
  const removedLine = diffProjects(stylos, edit(p => { delete p.rules[0].lines['text/special/{hue}'] }))
  assert(removedLine.some(c => c.type === 'rule' && c.template === 'text/special/{hue}' && c.after === null))
  const opacity = diffProjects(stylos, edit(p => { p.roles['text/base'].opacity = { light: 0.2, dark: 0.3 } }))
  assert(opacity.some(c => c.type === 'property' && c.of === 'role' && c.property === 'opacity'))
  const alpha = diffProjects(stylos, edit(p => { p.palette.colors['slate/50'].alpha = 0.5 }))
  assert(alpha.some(c => c.type === 'property' && c.of === 'color' && c.property === 'alpha'))
  const theme = diffProjects(stylos, edit(p => { p.themes[1].name = 'Night' }))
  assert(theme.some(c => c.type === 'property' && c.of === 'theme' && c.id === 'dark' && c.after === 'Night'))
  const order = diffProjects(stylos, edit(p => { p.palette.groups[0].members.reverse() }))
  assert(order.some(c => c.type === 'property' && c.of === 'group' && c.property === 'members'))
  const exclude = diffProjects(stylos, edit(p => { p.rules[0].exclude.push('slate') }))
  assert(exclude.some(c => c.type === 'property' && c.of === 'rule' && c.property === 'exclude'))
})

test('changes are the difference between two projects', () => {
  let project = setColor(stylos, 'slate/50', 'light', '#f0f0f0')
  project = bindRole(project, 'text/base', 'light', { palette: 'slate/800' })
  project = setRuleLine(project, SPECIAL, 'text/special/{hue}', 'dark', '{hue}/700')
  project = addRamp(project, 'brand', 'teal')
  const changes = diffProjects(stylos, project)
  assert(changes.some(change => change.type === 'color' && change.path === 'slate/50' && change.key === 'light' && change.after === '#f0f0f0'))
  assert(changes.some(change => change.type === 'role' && change.path === 'text/base' && change.theme === 'light'))
  assert(changes.some(change => change.type === 'rule' && change.template === 'text/special/{hue}' && change.after === '{hue}/700'))
  assert(changes.some(change => change.type === 'group' && change.id === 'brand' && change.change === 'added'))
  assert.deepEqual(diffProjects(stylos, stylos), [])
})

/** A project that is nothing like Stylos: three themes, one shared palette, a role chain. */
function sharedProject() {
  const ramp = (id, values) => values.map((hex, i) => [`${id}/${i + 1}`, { values: { [SHARED]: hex } }])
  const colors = Object.fromEntries([...ramp('gray', ['#fafafa', '#a0a0a0', '#202020']), ...ramp('blue', ['#e0ecff', '#3b82f6', '#102a5c']), ['white', { values: { [SHARED]: '#ffffff' } }]])
  return {
    format: 'colors-project', version: 1, name: 'Sample',
    themes: [{ id: 'day', name: 'Day' }, { id: 'night', name: 'Night' }, { id: 'contrast', name: 'High contrast' }],
    palette: { themed: false, groups: [{ id: 'gray', kind: 'ramp', members: ['gray/1', 'gray/2', 'gray/3'] }, { id: 'blue', kind: 'ramp', members: ['blue/1', 'blue/2', 'blue/3'] }, { id: '', kind: 'loose', members: ['white'] }], colors },
    roles: {
      'bg/canvas': { bindings: { day: { palette: 'white' }, night: { palette: 'gray/3' }, contrast: { value: '#000000' } }, kind: 'surface' },
      'fg/default': { bindings: { day: { palette: 'gray/3' }, night: { palette: 'gray/1' }, contrast: { palette: 'white' } }, kind: 'text' },
      'fg/link': { bindings: { [SHARED]: { role: 'fg/default' } }, opacity: { day: 0.8 } },
    },
    rules: [{ id: 'accents', type: 'hue-family', exclude: ['gray'], lines: { 'accent/{hue}': { [SHARED]: '{hue}/2' } } }],
  }
}

test('a general project: any themes, a shared palette, role chains and shared rule lines', () => {
  const project = sharedProject()
  assert.deepEqual(validateProject(project), { errors: [], warnings: [] })
  assert.deepEqual(resolveRole(project, 'fg/link', 'day'), { path: 'fg/link', hex: '#202020', alpha: 0.8, palette: 'gray/3', via: ['fg/link', 'fg/default'], generated: null })
  assert.equal(resolveRole(project, 'bg/canvas', 'contrast').hex, '#000000')
  assert.equal(resolveRole(project, 'accent/blue', 'night').palette, 'blue/2')
  assert(!allRoles(project).has('accent/gray'))
  const edited = setColor(project, 'blue/2', 'night', '#2563EB')
  assert.equal(colorValue(edited, 'blue/2', 'day'), '#2563eb', 'a shared palette changes in every theme at once')
})

test('a general project reports what is broken and warns on what is only unusual', () => {
  const project = sharedProject()
  project.palette.groups[1].members.pop()
  delete project.palette.colors['blue/3']
  assert.deepEqual(validateProject(project).errors, [])
  assert.equal(validateProject(project).warnings.length, 1, 'a ramp with other steps is a warning')
  const cycle = sharedProject()
  cycle.roles['fg/default'].bindings.day = { role: 'fg/link' }
  assert(validateProject(cycle).errors.some(error => error.includes('alias cycle')))
  const kinds = structuredClone(stylos)
  kinds.rules[0].kinds = { 'text/special/{hue}': 'text', 'nowhere/{hue}': 'border' }
  assert.equal(allRoles(kinds).get('text/special/blue').kind, 'text', 'the kind of a line reaches the roles it makes')
  assert(validateProject(kinds).errors.some(error => error.includes('nowhere/{hue} has a kind but is not a line')))
  kinds.rules[0].kinds = { 'text/special/{hue}': 'ink' }
  assert(validateProject(kinds).errors.some(error => error.includes('unknown kind')))
  assert.throws(() => removeColors(sharedProject(), ['gray/3']), /Still in use/)
  assert.deepEqual(validateProject(removeColors(sharedProject(), ['blue/3'])).errors, [])
})

test('an empty project has two themes, one neutral ramp shared by both and no roles', async () => {
  const { emptyProject, NEUTRAL_STEPS } = await import('../apps/colors/src/new-project.mjs')
  const project = emptyProject('  Fresh ')
  assert.equal(project.name, 'Fresh')
  assert.deepEqual(validateProject(project), { errors: [], warnings: [] })
  assert.deepEqual(project.themes.map(theme => theme.id), ['light', 'dark'])
  assert.equal(project.palette.themed, false)
  assert.deepEqual(project.palette.groups[0].members, NEUTRAL_STEPS.map(step => `neutral/${step}`))
  const values = project.palette.groups[0].members.map(path => project.palette.colors[path].values['*'])
  assert.equal(new Set(values).size, 11, 'every step differs')
  assert(values[0] > values[10], 'light to dark')
  assert.deepEqual(project.roles, {})
  assert.throws(() => emptyProject('  '), /needs a name/)
})

test('roles are added and removed; a role others follow is not removed', async () => {
  const { addRole, removeRole } = await import('../apps/colors/src/project.mjs')
  const { revertRole } = await import('../apps/colors/src/session.mjs')
  const { emptyProject } = await import('../apps/colors/src/new-project.mjs')
  const base = emptyProject('Roles')
  let project = addRole(base, 'surface/default', { palette: 'neutral/50' }, 'surface')
  project = addRole(project, 'surface/hover', { role: 'surface/default' }, 'surface')
  assert.deepEqual(validateProject(project).errors, [])
  assert.equal(resolveRole(project, 'surface/hover', 'dark').palette, 'neutral/50')
  assert.throws(() => addRole(project, 'surface/default', { palette: 'neutral/50' }), /already a role/)
  assert.throws(() => addRole(project, 'Bad Name', { palette: 'neutral/50' }), /letters, numbers and hyphens/)
  assert.throws(() => removeRole(project, 'surface/default'), /surface\/hover follows surface\/default/)
  assert.deepEqual(Object.keys(removeRole(project, 'surface/hover').roles), ['surface/default'])
  assert.deepEqual(Object.keys(revertRole(removeRole(project, 'surface/hover'), base, 'surface/default').roles), [], 'reverting an added role removes it')
  assert.throws(() => removeRole(stylos, 'text/special/blue'), /made by a hue-family rule/)
  const saved = addRole(base, 'text/body', { palette: 'neutral/900' }, 'text')
  const deleted = removeRole(saved, 'text/body')
  assert.deepEqual(revertRole(deleted, saved, 'text/body', 'light').roles['text/body'], saved.roles['text/body'], 'reverting a deleted role in one theme brings it back whole')
})
