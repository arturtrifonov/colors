import test from 'node:test'
import assert from 'node:assert/strict'
import { allRoles, ruleHues, resolveRole, validateProject } from '../apps/colors/src/project.mjs'
import { importProject, themesOf } from '../apps/colors/src/import/build.mjs'
import { projectFromSnapshot } from '../apps/colors/src/stylos-project.mjs'
import { stylosSnapshot } from './stylos-snapshot.mjs'
import { SAMPLES } from './lib/colors-import-samples.mjs'

const imported = name => importProject(SAMPLES[name]())
const valid = project => assert.deepEqual(validateProject(project).errors, [])

test('Stylos, written as a Figma export and imported, is the project the Stylos adapter makes', () => {
  const expected = projectFromSnapshot(stylosSnapshot())
  const { project, errors, questions } = imported('stylos')
  assert.deepEqual(errors, [])
  assert.deepEqual(questions, [], 'a Stylos export leaves nothing to ask')
  valid(project)
  assert.deepEqual(project.themes, expected.themes)
  assert.equal(project.palette.themed, true)
  assert.deepEqual(project.palette.colors, expected.palette.colors)
  const groups = list => Object.fromEntries(list.map(group => [group.id, [group.kind, group.members]]))
  assert.deepEqual(groups(project.palette.groups), groups(expected.palette.groups))

  // Every role, authored or made by the special scale, lands on the same
  // colour, opacity and step in both themes.
  const ours = allRoles(project), theirs = allRoles(expected)
  assert.deepEqual([...ours.keys()].sort(), [...theirs.keys()].sort())
  for (const path of theirs.keys()) for (const theme of ['light', 'dark']) {
    const a = resolveRole(project, path, theme, ours), b = resolveRole(expected, path, theme, theirs)
    assert.deepEqual([a.hex, a.alpha, a.palette], [b.hex, b.alpha, b.palette], `${path} (${theme})`)
  }
  assert.equal(project.rules.length, 1)
  const [rule] = project.rules
  assert.equal(rule.id, 'special')
  assert.deepEqual(rule.lines, expected.rules[0].lines)
  assert.deepEqual(ruleHues(project, rule), ruleHues(expected, expected.rules[0]))
  // Kinds come from the scopes the export gives. Stylos scopes its backdrop as
  // a fill (it fills frames), where its adapter names kinds by area; the
  // special scale's lines keep theirs in the rule.
  for (const [path, role] of Object.entries(project.roles)) assert.equal(role.kind, path === 'shadow/backdrop' ? 'surface' : expected.roles[path].kind, path)
  assert.equal(ours.get('text/special/blue').kind, 'text')
  assert.equal(ours.get('border/special/blue').kind, 'border')
})

test('one palette for every theme: a shared palette, themes only in the roles', () => {
  const { project, errors, questions } = imported('shared-primitives')
  assert.deepEqual(errors, [])
  valid(project)
  assert.equal(project.palette.themed, false)
  assert.deepEqual(project.themes.map(theme => theme.name), ['Light', 'Dark'])
  assert.equal(project.palette.colors['blue/500'].values['*'] !== undefined, true, 'the colors/ namespace is not a group')
  assert.deepEqual(project.palette.groups.find(group => group.kind === 'loose').members.sort(), ['black', 'white'])
  assert.deepEqual(project.roles['bg/canvas'].bindings, { light: { palette: 'white' }, dark: { palette: 'slate/950' } })
  assert.deepEqual(questions.map(q => q.type), ['collection-name', 'kind'], 'an unnamed collection and unknown kinds are asked, not guessed')
  assert.equal(questions[1].roles.length, 8)
})

test('tonal palettes: steps in their own order, a variant ramp, a per-hue family as a rule', () => {
  const { project, errors } = imported('tonal')
  assert.deepEqual(errors, [])
  valid(project)
  assert.equal(project.palette.groups.find(group => group.id === 'neutral-variant').variantOf, 'neutral')
  const [rule] = project.rules
  assert.deepEqual(rule.lines['sys/color/{hue}'], { light: '{hue}/40', dark: '{hue}/80' })
  assert.deepEqual(rule.exclude.sort(), ['neutral', 'neutral-variant'])
  assert(!project.roles['sys/color/primary'], 'a role the rule gives back is not stored')
  assert.equal(resolveRole(project, 'sys/color/primary', 'dark').palette, 'primary/80')
})

test('themes as modes of one palette collection, alpha ramps kept as alpha', () => {
  const { project, errors } = imported('scales')
  assert.deepEqual(errors, [])
  valid(project)
  assert.equal(project.palette.themed, true)
  const alpha = project.palette.groups.find(group => group.id === 'blueA')
  assert.equal(alpha.alpha, true)
  assert.equal(alpha.variantOf, 'blue')
  assert(project.palette.colors[alpha.members[0]].alpha < 1)
  assert.notEqual(project.palette.colors['blue/1'].values.light, project.palette.colors['blue/1'].values.dark)
})

test('a product theme over a palette library: role references, descriptions, kinds from scopes', () => {
  const { project, errors } = imported('library-consumer')
  assert.deepEqual(errors, [])
  valid(project)
  assert.deepEqual(project.roles['app/background/selection/default'].bindings, { '*': { role: 'app/background/editor' } })
  assert.equal(project.roles['app/background/selection/default'].description, 'Unselected row.')
  assert.equal(project.roles['app/foreground/default'].kind, 'text')
  assert.equal(project.roles['app/border/divider'].kind, 'border')
  assert.equal(resolveRole(project, 'app/foreground/selection/default', 'dark').hex, project.palette.colors['mono/white'].values.dark)
})

test('a theme without its palette library is refused, with the reason', () => {
  const [, , light] = SAMPLES['library-consumer']()
  const { project, errors } = importProject([light])
  assert.equal(project, null)
  assert.deepEqual(errors, ["16 role(s), such as app/background/canvas, refer to collection palette.light, which is not in the import; add that collection's export."],
    'a missing collection is said once, with every role that needs it counted, those through other roles too')
})

test('plain DTCG: one theme, references and literal role values', () => {
  const palette = { name: 'palette.json', document: { blue: Object.fromEntries([['100', '#dbeafe'], ['500', '#3b82f6'], ['900', '#1e3a8a']].map(([step, hex]) => [step, { $type: 'color', $value: hex }])) } }
  const roles = { name: 'roles.json', document: { $type: 'color', accent: { $value: '{blue.500}' }, scrim: { $value: '#00000080' } } }
  const { project, errors } = importProject([palette, roles])
  assert.deepEqual(errors, [])
  valid(project)
  assert.deepEqual(project.themes, [{ id: 'default', name: 'Default' }])
  assert.equal(project.source.format, 'dtcg')
  assert.deepEqual(project.roles.accent.bindings, { default: { palette: 'blue/500' } })
  assert.deepEqual(project.roles.scrim.bindings, { default: { value: '#000000' } })
  assert.equal(project.roles.scrim.opacity.default, 128 / 255)
})

test('theme names drop the words every mode shares', () => {
  assert.deepEqual(themesOf(['color.light', 'color.dark']).map(t => [t.id, t.name]), [['light', 'Light'], ['dark', 'Dark']])
  assert.deepEqual(themesOf(['Light Mode', 'Dark Mode', 'High contrast Mode']).map(t => t.id), ['light', 'dark', 'high-contrast'])
  assert.deepEqual(themesOf(['Mode 1']).map(t => t.name), ['Mode 1'])
  assert.deepEqual(themesOf(['A', 'a']).map(t => t.id), ['a', 'a-2'])
})

test('one document holding primitives and the roles that use them gives both a palette and roles', () => {
  const steps = { 100: '#dbeafe', 500: '#3b82f6', 900: '#1e3a8a' }
  const document = { $type: 'color', blue: Object.fromEntries(Object.entries(steps).map(([step, hex]) => [step, { $value: hex }])),
    white: { $value: '#ffffff' }, text: { $value: '{blue.900}' }, accent: { $value: '{blue.500}' }, surface: { $value: '{white}' } }
  const { project, errors } = importProject([{ name: 'tokens.json', document }])
  assert.deepEqual(errors, [])
  valid(project)
  assert.deepEqual(project.palette.groups.map(group => [group.id, group.kind]), [['blue', 'ramp'], ['loose', 'loose']])
  assert.deepEqual(Object.keys(project.roles).sort(), ['accent', 'surface', 'text'])
  assert.deepEqual(project.roles.surface.bindings, { default: { palette: 'white' } })
})

test('a folded family keeps its preview kind in the rule; one with mixed kinds is not folded', () => {
  const ramp = hue => Object.fromEntries([['100', '#eeeeee'], ['500', '#888888'], ['900', '#111111']].map(([step, hex]) => [step, { $value: hex }]))
  const document = kinds => ({ $type: 'color', blue: ramp(), red: ramp(), green: ramp(),
    text: Object.fromEntries(['blue', 'red', 'green'].map((hue, i) => [hue, { $value: `{${hue}.900}`, $extensions: { 'com.figma.scopes': [kinds[i]] } }])) })
  const same = importProject([{ name: 'tokens.json', document: document(['TEXT_FILL', 'TEXT_FILL', 'TEXT_FILL']) }]).project
  valid(same)
  assert.deepEqual(same.rules[0].kinds, { 'text/{hue}': 'text' })
  assert.equal(allRoles(same).get('text/red').kind, 'text')
  const mixed = importProject([{ name: 'tokens.json', document: document(['TEXT_FILL', 'STROKE_COLOR', 'TEXT_FILL']) }]).project
  assert.deepEqual(mixed.rules, [])
  assert.equal(mixed.roles['text/red'].kind, 'border')
})

test('answers from the review rename, set kinds and close the questions they answer', () => {
  const inputs = SAMPLES['shared-primitives']()
  const first = importProject(inputs)
  const [nameQuestion, kindQuestion] = first.questions
  const kinds = Object.fromEntries(kindQuestion.roles.map(path => [path, 'surface']))
  const { project, questions, themes } = importProject(inputs, {
    name: '  Acme  ', themes: { light: 'Day', dark: ' ' }, collections: { [nameQuestion.collection]: 'semantic' }, kinds,
  })
  assert.equal(project.name, 'Acme')
  assert.deepEqual(project.themes, [{ id: 'light', name: 'Day' }, { id: 'dark', name: 'Dark' }], 'a blank answer keeps the recognised name')
  assert.deepEqual(themes.map(theme => theme.mode), ['Light', 'Dark'])
  assert.equal(project.source.collections.find(c => c.id === nameQuestion.collection).name, 'semantic')
  assert.deepEqual(questions, [])
  assert.equal(project.roles[kindQuestion.roles[0]].kind, 'surface')
})

test('a family can be kept as roles, and a line without a kind is asked about', () => {
  const ramp = () => Object.fromEntries([['100', '#eeeeee'], ['500', '#888888'], ['900', '#111111']].map(([step, hex]) => [step, { $value: hex }]))
  const inputs = [{ name: 'tokens.json', document: { $type: 'color', blue: ramp(), red: ramp(), green: ramp(),
    tint: Object.fromEntries(['blue', 'red', 'green'].map(hue => [hue, { $value: `{${hue}.500}` }])) } }]
  const folded = importProject(inputs)
  assert.deepEqual(folded.families, [{ id: 'tint', templates: ['tint/{hue}'], hues: ['blue', 'green', 'red'], folded: true }])
  assert.deepEqual(folded.questions.find(q => q.type === 'kind').lines, ['tint/{hue}'])
  const answered = importProject(inputs, { kinds: { 'tint/{hue}': 'surface' } })
  assert.deepEqual(answered.project.rules[0].kinds, { 'tint/{hue}': 'surface' })
  assert.equal(answered.questions.length, 0)
  const kept = importProject(inputs, { keepRoles: ['tint/{hue}'], kinds: { 'tint/{hue}': 'border', 'tint/red': 'text' } })
  valid(kept.project)
  assert.deepEqual(kept.project.rules, [])
  assert.equal(kept.families[0].folded, false, 'a family kept as roles is still listed, so it can be folded again')
  assert.equal(kept.project.roles['tint/blue'].kind, 'border', 'the line kind reaches the roles')
  assert.equal(kept.project.roles['tint/red'].kind, 'text', 'a role answered on its own keeps its answer')
})

test('the files are listed with the collection each was read as', () => {
  const { files } = imported('library-consumer')
  assert.deepEqual(files.map(file => [file.name, file.collection]), [
    ['palette.light.tokens.json', 'palette.light'], ['palette.dark.tokens.json', 'palette.dark'],
    ['Light Mode.tokens.json', 'collection-3'], ['Dark Mode.tokens.json', 'collection-3']])
})

test('a malformed colour value is a problem of the import, not a failure of the reader', () => {
  const bad = [{ name: 'bad.json', document: { color: { $type: 'color', $value: { components: null } }, other: { $type: 'color', $value: { colorSpace: 'srgb', components: [1, 'x', 0] } } } }]
  const { project, errors } = importProject(bad)
  assert.equal(project, null)
  assert(errors.includes('color (bad.json) has a colour value that cannot be read.'))
  assert(errors.includes('other (bad.json) has a colour value that cannot be read.'))
})

test('a fill is shown as a background when its name says so or it may fill frames only, as a button otherwise', async () => {
  const { kindOf } = await import('../apps/colors/src/import/infer.mjs')
  assert.equal(kindOf('bg/canvas', ['FRAME_FILL', 'SHAPE_FILL']).kind, 'background')
  assert.equal(kindOf('app/background/editor', ['ALL_SCOPES']).kind, 'background')
  assert.equal(kindOf('panel/base', ['FRAME_FILL']).kind, 'background')
  assert.equal(kindOf('action/primary/default', ['FRAME_FILL', 'SHAPE_FILL']).kind, 'surface')
  assert.equal(kindOf('fg/default', ['TEXT_FILL', 'SHAPE_FILL']).kind, 'text')
  assert.equal(imported('shared-primitives').project.roles['bg/canvas'].kind, 'background')
})

test('every sample goes back to Figma in the layout it came from and imports again as the same project', async () => {
  const { createProjectFigmaFiles } = await import('../apps/colors/src/figma-export.mjs')
  for (const name of Object.keys(SAMPLES)) {
    const first = imported(name).project
    const files = createProjectFigmaFiles(first)
    const again = importProject(files.map(file => ({ name: file.name, document: file.document })), { name: first.name }).project
    assert(again, `${name} imports again`)
    valid(again)
    assert.deepEqual(again.figma.collections.map(c => [c.name, c.holds, c.modes]), first.figma.collections.map(c => [c.name, c.holds, c.modes]), `${name}: the same collections and modes`)
    assert.deepEqual(again.themes, first.themes, name)
    assert.deepEqual(again.palette, first.palette, name)
    const a = allRoles(first), b = allRoles(again)
    assert.deepEqual([...b.keys()].sort(), [...a.keys()].sort(), name)
    for (const path of a.keys()) {
      assert.equal(b.get(path).kind ?? null, a.get(path).kind ?? null, `${name}: ${path} is shown the same way`)
      for (const theme of first.themes.map(t => t.id)) {
        const x = resolveRole(first, path, theme, a), y = resolveRole(again, path, theme, b)
        assert.deepEqual([y.hex, y.alpha, y.palette, y.via], [x.hex, x.alpha, x.palette, x.via], `${name}: ${path} (${theme})`)
      }
    }
    assert.deepEqual(again.rules, first.rules, `${name}: the same rules`)
  }
})

test('a project made in Colors goes to Figma in the default layout', async () => {
  const { createProjectFigmaFiles } = await import('../apps/colors/src/figma-export.mjs')
  const { emptyProject } = await import('../apps/colors/src/new-project.mjs')
  const { addRole } = await import('../apps/colors/src/project.mjs')
  let project = addRole(emptyProject('Made here'), 'bg/canvas', { palette: 'neutral/50' }, 'background')
  project = addRole(project, 'text/body', { palette: 'neutral/900' }, 'text')
  project.roles['text/muted'] = { bindings: { '*': { role: 'text/body' } }, opacity: { light: 0.6, dark: 0.6 }, kind: 'text' }
  const files = createProjectFigmaFiles(project)
  assert.deepEqual(files.map(file => [file.collection, file.mode, file.count]), [['palette', 'Value', 11], ['color', 'Light', 3], ['color', 'Dark', 3]])
  const muted = files[1].document.text.muted
  assert.deepEqual(muted.$extensions['com.figma.composedColor'], { colorArg: { type: 'alias', alias: { targetVariableName: 'text/body', targetVariableSetName: 'color' } }, opacityArg: { type: 'number', value: 60 } })
  const again = importProject(files.map(file => ({ name: file.name, document: file.document }))).project
  assert.equal(again.roles['text/muted'].bindings['*'].role, 'text/body')
  assert.equal(resolveRole(again, 'text/muted', 'dark').alpha, 0.6)
  assert.deepEqual(again.figma.collections.map(c => c.name), ['palette', 'color'])
})

test('roles of collections that also hold colours go back to their own collections', async () => {
  const { createProjectFigmaFiles } = await import('../apps/colors/src/figma-export.mjs')
  const file = hue => ({ name: `${hue}.json`, document: { $type: 'color',
    [hue]: Object.fromEntries([['100', '#eeeeee'], ['500', '#888888'], ['900', '#111111']].map(([step, hex]) => [step, { $value: hex }])),
    text: { [hue]: { $value: `{${hue}.900}` } } } })
  const { project } = importProject([file('blue'), file('red')])
  valid(project)
  const files = createProjectFigmaFiles(project)
  assert.deepEqual(files.map(each => [each.collection, Object.keys(each.document.text ?? {})]), [['blue', ['blue']], ['red', ['red']]])
})

test('a one-mode collection whose contents come to differ by theme takes a mode per theme', async () => {
  const { createProjectFigmaFiles } = await import('../apps/colors/src/figma-export.mjs')
  const palette = { name: 'palette.json', document: { $extensions: { 'com.figma.modeName': 'Value' }, $type: 'color', mono: { white: { $value: '#ffffff' }, black: { $value: '#000000' } }, gray: Object.fromEntries([['1', '#eeeeee'], ['2', '#888888'], ['3', '#111111']].map(([s, h]) => [s, { $value: h }])) } }
  const roles = mode => ({ name: `roles.${mode}.json`, document: { $extensions: { 'com.figma.modeName': mode }, $type: 'color', bg: { $value: mode === 'Light' ? '{gray.1}' : '{gray.3}' } } })
  const overlay = { name: 'overlay.json', document: { $extensions: { 'com.figma.modeName': 'Mode 1' }, $type: 'color', ink: { $value: '{mono.white}' } } }
  let { project } = importProject([palette, roles('Light'), roles('Dark'), overlay])
  valid(project)
  const single = createProjectFigmaFiles(project).filter(file => file.document.ink)
  assert.deepEqual(single.map(file => file.mode), ['Mode 1'], 'unchanged, it keeps its one mode')
  project = structuredClone(project)
  project.roles.ink.bindings = { light: { palette: 'mono/white' }, dark: { palette: 'mono/black' } }
  valid(project)
  const split = createProjectFigmaFiles(project).filter(file => file.document.ink)
  assert.deepEqual(split.map(file => [file.mode, file.document.ink.$extensions['com.figma.aliasData'].targetVariableName]), [['Light', 'mono/white'], ['Dark', 'mono/black']])
})
