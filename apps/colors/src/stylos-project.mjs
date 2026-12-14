// Stylos as a Colors project (PLAN.md §2, step 1). Translates the canonical
// snapshot and the `stylos-color-changes` draft format to and from the general
// project, so the server, `colors:review` and the Figma plugin keep their
// formats until storage changes in step 2. Stylos's own invariants — two
// themes, every source token kept, the disabled scale lines' fixed hue
// (FND-COLOR-08) — stay checked here, by model.mjs, not by the general model.

import { MODES, assignRole, assignScale, exportChanges, importAssignments, importChanges, noAssignments, scaleKeepsHue } from './model.mjs'
import { FORMAT, SHARED, VERSION, lastSegment } from './project.mjs'

/** @typedef {import('./model.mjs').Snapshot} Snapshot */
/** @typedef {import('./model.mjs').Palette} StylosPalette */
/** @typedef {import('./model.mjs').Coordinates} StylosCoordinates */
/** @typedef {import('./model.mjs').Assignments} Assignments */
/** @typedef {import('./project.mjs').Project} Project */

const PALETTE = 'palette/'
export const SPECIAL = 'special'
const strip = (/** @type {string} */ ref) => ref.startsWith(PALETTE) ? ref.slice(PALETTE.length) : ref
/** Stylos writes one shared reference as `default`; the project writes `*`. */
const fromStylosRef = (/** @type {Record<string,string>} */ ref) => Object.fromEntries(Object.entries(ref).map(([mode, target]) => [mode === 'default' ? SHARED : mode, strip(target)]))
/** A Stylos role is shown by its area: backgrounds as a background, surfaces as buttons. */
const kindOf = (/** @type {string} */ path) => {
  const area = path.split('/')[0]
  return area === 'text' || area === 'border' || area === 'shadow' || area === 'background' ? area : 'surface'
}

/** Stylos's checks, carried by its project as rules (PLAN.md §6): every hue has
 * the same steps, and its semantic roles are bound to palette steps. */
export const STYLOS_CHECKS = [{ id: 'same-steps', type: 'same-steps' }, { id: 'palette-only', type: 'palette-only' }]
/** Where Stylos goes in Figma: a palette collection per theme, the semantic
 * roles in `color` and the special scale's in `color.special`. */
export const STYLOS_FIGMA = { collections: [
  { name: 'palette.light', holds: 'palette', modes: { light: 'palette.light' } },
  { name: 'palette.dark', holds: 'palette', modes: { dark: 'palette.dark' } },
  { name: 'color', holds: 'roles', modes: { light: 'color.light', dark: 'color.dark' } },
  { name: 'color.special', holds: 'roles', modes: { light: 'color.light', dark: 'color.dark' }, rules: ['special'] },
] }
/** Only the disabled lines name a fixed colour (FND-COLOR-08). @param {string[]} templates */
const fixedLines = templates => templates.filter(template => !scaleKeepsHue(template))

/** The special scale's lines take their kind from their area, as Stylos roles do.
 * @param {string[]} templates */
const specialKinds = templates => Object.fromEntries(templates.map(template => [template, kindOf(template)]))

/** Ramps in source order; `mono` and anything without a numbered step are loose.
 * @param {StylosPalette} palette */
function groupsOf(palette) {
  /** @type {Map<string, string[]>} */
  const groups = new Map()
  for (const path of Object.keys(palette)) {
    const id = path.split('/')[0]
    groups.set(id, [...(groups.get(id) ?? []), path])
  }
  return [...groups].map(([id, members]) => {
    const ramp = id !== 'mono' && members.every(path => /^\d+$/.test(lastSegment(path)))
    return ramp ? { id, kind: /** @type {const} */ ('ramp'), members: members.sort((a, b) => Number(lastSegment(a)) - Number(lastSegment(b))) }
      : { id, kind: /** @type {const} */ ('loose'), members }
  })
}

/** The canonical Stylos snapshot as a project. Generated special roles are not
 * copied: the `special` rule produces them. @param {Snapshot} snapshot @returns {Project} */
export function projectFromSnapshot(snapshot) {
  return projectFromStylosState(snapshot, snapshot.palette, {}, noAssignments())
}

/** A Stylos editing state — palette with additions, LCH coordinates keyed
 * `mode:path`, role and scale assignments — as a project.
 * @param {Snapshot} snapshot @param {StylosPalette} palette @param {StylosCoordinates} coordinates @param {Assignments} assignments
 * @returns {Project} */
export function projectFromStylosState(snapshot, palette, coordinates, assignments) {
  const colors = Object.fromEntries(Object.entries(palette).map(([path, values]) => [path, { values: { light: values.light.toLowerCase(), dark: values.dark.toLowerCase() } }]))
  for (const [key, point] of Object.entries(coordinates)) {
    const [mode, path] = key.split(':')
    if (colors[path]) colors[path].coordinates = { ...colors[path].coordinates, [mode]: structuredClone(point) }
  }
  /** @type {Project['roles']} */
  const roles = {}
  for (const role of snapshot.roles.filter(item => !item.generated)) {
    const bindings = Object.fromEntries(Object.entries(fromStylosRef(role.ref)).map(([theme, target]) => [theme, { palette: target }]))
    for (const [mode, ref] of Object.entries(assignments.roles[role.path] ?? {})) {
      if (bindings[SHARED]) { for (const each of MODES) bindings[each] ??= structuredClone(bindings[SHARED]); delete bindings[SHARED] }
      bindings[mode] = { palette: strip(ref) }
    }
    /** @type {Project['roles'][string]} */
    const entry = { bindings, kind: kindOf(role.path) }
    if (MODES.some(mode => role.alpha[mode] !== 1)) entry.opacity = { light: role.alpha.light, dark: role.alpha.dark }
    roles[role.path] = entry
  }
  const scale = /** @type {{exclude:string[], roles:Record<string,Record<string,string>>}} */ (snapshot.specialScale)
  const lines = Object.fromEntries(Object.entries(scale.roles).map(([template, ref]) => {
    const targets = fromStylosRef(ref)
    for (const [mode, target] of Object.entries(assignments.scale[template] ?? {})) {
      if (targets[SHARED]) { for (const each of MODES) targets[each] ??= targets[SHARED]; delete targets[SHARED] }
      targets[mode] = strip(target)
    }
    return [template, targets]
  }))
  return {
    format: FORMAT, version: VERSION, name: 'Stylos',
    themes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }],
    palette: { themed: true, groups: groupsOf(palette), colors },
    roles,
    rules: [{ id: SPECIAL, type: 'hue-family', exclude: [...scale.exclude], lines, kinds: specialKinds(Object.keys(lines)), fixedLines: fixedLines(Object.keys(lines)) },
      ...structuredClone(STYLOS_CHECKS)],
    figma: structuredClone(STYLOS_FIGMA),
    source: { kind: 'stylos', fingerprint: snapshot.fingerprint, version: snapshot.version },
  }
}

/** The project's Stylos editing state, assignments relative to the snapshot.
 * @param {Snapshot} snapshot @param {Project} project
 * @returns {{palette:StylosPalette, coordinates:StylosCoordinates, assignments:Assignments}} */
export function stylosStateFromProject(snapshot, project) {
  const ids = project.themes.map(theme => theme.id)
  if (!project.palette.themed || ids.length !== 2 || !MODES.every(mode => ids.includes(mode))) throw new Error('A Stylos project has a light and a dark palette.')
  // The draft format records values, coordinates and bindings. Anything else a
  // project can change would be dropped on export, so it is refused instead.
  for (const [path, color] of Object.entries(project.palette.colors)) {
    if ((color.alpha ?? 1) !== 1) throw new Error(`A Stylos palette colour is opaque: ${path}.`)
    if (color.description) throw new Error(`A Stylos draft records no colour descriptions: ${path}.`)
  }
  const sourceRoles = new Map(snapshot.roles.filter(item => !item.generated).map(role => [role.path, role]))
  for (const [path, role] of Object.entries(project.roles)) {
    const source = sourceRoles.get(path)
    if (!source) throw new Error(`A Stylos draft cannot add a role: ${path}.`)
    for (const mode of MODES) if ((role.opacity?.[mode] ?? 1) !== source.alpha[mode]) throw new Error(`A Stylos draft cannot change a role's opacity: ${path} (${mode}).`)
    if (role.description || (role.kind ?? null) !== kindOf(path)) throw new Error(`A Stylos draft records no role descriptions or kinds: ${path}.`)
  }
  const rules = /** @type {import('./project.mjs').HueFamily[]} */ (project.rules.filter(item => item.id === SPECIAL))
  const scale = /** @type {{exclude:string[], roles:Record<string,Record<string,string>>}} */ (snapshot.specialScale)
  // Its checks may be absent from a project kept before they were rules, but not changed.
  const checks = project.rules.filter(item => item.id !== SPECIAL)
  if (checks.some(item => !STYLOS_CHECKS.some(check => JSON.stringify(check) === JSON.stringify(item)))) throw new Error('A Stylos draft cannot change its rules.')
  if (rules.length !== 1 || rules[0].type !== 'hue-family') throw new Error('A Stylos project has its special scale as a rule.')
  if (rules[0].fixedLines && JSON.stringify(rules[0].fixedLines) !== JSON.stringify(fixedLines(Object.keys(rules[0].lines)))) throw new Error('A Stylos draft cannot change which special scale lines name a fixed colour.')
  if (project.figma && JSON.stringify(project.figma) !== JSON.stringify(STYLOS_FIGMA)) throw new Error('A Stylos draft records no Figma layout of its own.')
  if (JSON.stringify(rules[0].kinds ?? {}) !== JSON.stringify(specialKinds(Object.keys(rules[0].lines)))) throw new Error('A Stylos draft records no kinds of special scale lines: they follow their area.')
  if (JSON.stringify([...rules[0].exclude].sort()) !== JSON.stringify([...scale.exclude].sort())) throw new Error('A Stylos draft cannot change which hues the special scale excludes.')
  const templates = Object.keys(rules[0].lines)
  if (templates.length !== Object.keys(scale.roles).length || templates.some(template => !scale.roles[template])) throw new Error('A Stylos draft cannot add or remove special scale lines.')
  /** @type {StylosPalette} */
  const palette = {}
  /** @type {StylosCoordinates} */
  const coordinates = {}
  for (const group of project.palette.groups) for (const path of group.members) {
    const color = project.palette.colors[path]
    palette[path] = { light: color.values.light, dark: color.values.dark }
    for (const [mode, point] of Object.entries(color.coordinates ?? {})) coordinates[`${mode}:${path}`] = structuredClone(point)
  }
  let assignments = noAssignments()
  for (const role of snapshot.roles.filter(item => !item.generated)) {
    const bindings = project.roles[role.path]?.bindings
    if (!bindings) throw new Error(`A Stylos project keeps every source role: ${role.path}.`)
    for (const mode of MODES) {
      const binding = bindings[mode] ?? bindings[SHARED]
      if (!binding || !('palette' in binding)) throw new Error(`${role.path} (${mode}) must be bound to a palette step in Stylos.`)
      assignments = assignRole(snapshot, assignments, role.path, mode, PALETTE + binding.palette)
    }
  }
  const rule = project.rules.find(item => item.id === SPECIAL)
  if (!rule) throw new Error('A Stylos project keeps its special scale.')
  for (const [template, targets] of Object.entries(rule.lines)) for (const mode of MODES) {
    assignments = assignScale(snapshot, assignments, template, mode, PALETTE + (targets[mode] ?? targets[SHARED]))
  }
  return { palette, coordinates, assignments }
}

/** The project as a `stylos-color-changes` draft against the snapshot. Throws
 * where the project breaks a Stylos invariant. @param {Snapshot} snapshot @param {Project} project */
export function stylosChangesFromProject(snapshot, project) {
  const { palette, coordinates, assignments } = stylosStateFromProject(snapshot, project)
  return exportChanges(snapshot, palette, coordinates, assignments)
}

/** A `stylos-color-changes` draft (versions 1–3) as a project. @param {Snapshot} snapshot @param {unknown} input */
export function projectFromStylosChanges(snapshot, input) {
  const palette = importChanges(snapshot, input)
  const changes = /** @type {import('./model.mjs').ChangeSet} */ (input)
  return projectFromStylosState(snapshot, palette, changes.coordinates ?? {}, importAssignments(snapshot, changes, palette))
}
