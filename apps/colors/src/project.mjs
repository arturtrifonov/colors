// The general Colors project (PLAN.md §2, step 1). A project is a complete
// document: themes, a palette, roles and rules. It assumes nothing about
// Stylos — two themes, `hue/step` paths, a `mono` group and the special scale
// are one project's content, read in by stylos-project.mjs.
// Shared by the browser, the server and the CLI: no filesystem or browser APIs.

/** @typedef {{id:string, name:string}} Theme */
/** @typedef {{space:'oklch'|'cielch', lch:[number,number,number]}} Coordinate */
/** A colour's values by theme id; a palette shared by every theme uses `*`.
 * @typedef {{values:Record<string,string>, alpha?:number, coordinates?:Record<string,Coordinate>, description?:string}} Color */
/** @typedef {{id:string, kind:'ramp'|'loose', members:string[], alpha?:boolean, variantOf?:string|null}} Group */
/** @typedef {{palette:string}|{role:string}|{value:string}} Binding */
/** How a role's colour is shown — a preview kind, not what the role means,
 * which is the system's to say: as a background, a button (a surface), text,
 * a border or a shadow.
 * @typedef {'background'|'surface'|'text'|'border'|'shadow'} RoleKind */
/** @typedef {{bindings:Record<string,Binding>, opacity?:Record<string,number>, kind?:RoleKind|null, description?:string}} Role */
/** Lines of roles repeated for every hue group. A target is a palette path in
 * which `{hue}` stands for the group, or a fixed path. Bindings and rule targets
 * keyed `*` apply to every theme that has none of its own. A line may name the
 * preview kind its roles take, by template. When `fixedLines` is given, only
 * the lines it names may target a fixed colour; every other line keeps its
 * own hue (Stylos's FND-COLOR-08).
 * @typedef {{id:string, type:'hue-family', exclude:string[], lines:Record<string,Record<string,string>>, kinds?:Record<string,RoleKind>, fixedLines?:string[]}} HueFamily */
/** Checks a project may carry (PLAN.md §6): every opaque ramp has the same
 * steps; every authored role binds to a palette step.
 * @typedef {{id:string, type:'same-steps'}|{id:string, type:'palette-only'}} Check */
/** @typedef {HueFamily|Check} Rule */
/** Where a project goes in Figma (PLAN.md §6): its variable collections, the
 * mode each theme takes in each (`*` for a shared palette's one mode), and what
 * each holds. A palette collection holds the groups it names, or all; a role
 * collection the roles it names and those its rules make, or all the rest.
 * @typedef {{name:string, holds:'palette'|'roles', modes:Record<string,string>, groups?:string[], roles?:string[], rules?:string[]}} FigmaCollection */
/** @typedef {{collections:FigmaCollection[]}} FigmaLayout */
/** @typedef {{themed:boolean, groups:Group[], colors:Record<string,Color>}} Palette */
/** @typedef {{format:'colors-project', version:1, name:string, themes:Theme[], palette:Palette, roles:Record<string,Role>, rules:Rule[], figma?:FigmaLayout, source?:Record<string,unknown>}} Project */
/** @typedef {{path:string, hex:string, alpha:number, palette:string|null, via:string[], generated:string|null}} Resolved */

export const FORMAT = 'colors-project'
export const VERSION = 1
export const SHARED = '*'
export const HUE = '{hue}'
const HEX = /^#[0-9a-f]{6}$/
/** @type {RoleKind[]} */
export const KINDS = ['background', 'surface', 'text', 'border', 'shadow']
/** What the interface calls each kind: the way it is shown. */
export const KIND_LABELS = { background: 'Background', surface: 'Button', text: 'Text', border: 'Border', shadow: 'Shadow' }
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key)

export const themeIds = (/** @type {Project} */ project) => project.themes.map(theme => theme.id)
export const lastSegment = (/** @type {string} */ path) => path.split('/').at(-1) ?? ''

/** The key a theme's value lives under. @param {Project} project @param {string} theme */
export const valueKey = (project, theme) => project.palette.themed ? theme : SHARED

/** @param {Project} project @param {string} path @param {string} theme */
export function colorValue(project, path, theme) {
  const color = project.palette.colors[path]
  return color ? color.values[valueKey(project, theme)] ?? null : null
}

/** @param {Project} project @param {string} id */
export const groupById = (project, id) => project.palette.groups.find(group => group.id === id) ?? null

/** The project's hue-family rules. @param {Project} project @returns {HueFamily[]} */
export const hueFamilies = project => /** @type {HueFamily[]} */ (project.rules.filter(rule => rule.type === 'hue-family'))

/** Hue groups a hue-family rule applies to: opaque ramps not excluded. @param {Project} project @param {Rule} rule */
export function ruleHues(project, rule) {
  return project.palette.groups.filter(group => group.kind === 'ramp' && !group.alpha && !rule.exclude.includes(group.id)).map(group => group.id)
}

/** Roles a rule generates, by path. @param {Project} project @returns {Map<string, Role & {generated:string}>} */
export function generatedRoles(project) {
  const roles = new Map()
  for (const rule of project.rules) {
    if (rule.type !== 'hue-family') continue
    for (const hue of ruleHues(project, rule)) for (const [template, targets] of Object.entries(rule.lines)) {
      roles.set(template.replaceAll(HUE, hue), {
        bindings: Object.fromEntries(Object.entries(targets).map(([theme, target]) => [theme, { palette: target.replaceAll(HUE, hue) }])),
        ...(rule.kinds?.[template] ? { kind: rule.kinds[template] } : {}),
        generated: rule.id,
      })
    }
  }
  return roles
}

/** Every role, authored first, then generated; an authored role wins a clash.
 * @param {Project} project @returns {Map<string, Role & {generated:string|null}>} */
export function allRoles(project) {
  const roles = new Map(Object.entries(project.roles).map(([path, role]) => [path, { ...role, generated: null }]))
  for (const [path, role] of generatedRoles(project)) if (!roles.has(path)) roles.set(path, role)
  return roles
}

/** Follow a role to its colour in one theme. Opacity multiplies along the way.
 * @param {Project} project @param {string} path @param {string} theme @param {Map<string, Role & {generated:string|null}>} [roles]
 * @returns {Resolved} */
export function resolveRole(project, path, theme, roles = allRoles(project)) {
  const via = []
  let alpha = 1
  let current = path
  const generated = roles.get(path)?.generated ?? null
  for (;;) {
    const role = roles.get(current)
    if (!role) throw new Error(`Unknown role: ${current}.`)
    if (via.includes(current)) throw new Error(`${path} is part of an alias cycle through ${current}.`)
    via.push(current)
    alpha *= role.opacity?.[theme] ?? 1
    const binding = role.bindings[theme] ?? role.bindings[SHARED]
    if (!binding) throw new Error(`${current} has no binding in ${theme}.`)
    if ('value' in binding) return { path, hex: binding.value, alpha, palette: null, via, generated }
    if ('role' in binding) { current = binding.role; continue }
    const hex = colorValue(project, binding.palette, theme)
    if (!hex) throw new Error(`${current} (${theme}) needs ${binding.palette}, which the palette does not have.`)
    return { path, hex, alpha: alpha * (project.palette.colors[binding.palette].alpha ?? 1), palette: binding.palette, via, generated }
  }
}

/** Errors make a project unusable; warnings are shown and kept.
 * @param {Project} project @returns {{errors:string[], warnings:string[]}} */
export function validateProject(project) {
  const errors = [], warnings = []
  if (!project || project.format !== FORMAT || project.version !== VERSION) return { errors: ['This is not a Colors project (version 1).'], warnings }
  const themes = themeIds(project)
  if (!themes.length || new Set(themes).size !== themes.length || themes.includes(SHARED)) errors.push('Themes need distinct ids, at least one, and not "*".')
  const keys = project.palette.themed ? themes : [SHARED]
  const colors = project.palette.colors
  const membership = new Map()
  for (const group of project.palette.groups) {
    if (group.kind !== 'ramp' && group.kind !== 'loose') errors.push(`Group ${group.id} has an unknown kind.`)
    for (const path of group.members) {
      if (!own(colors, path)) errors.push(`Group ${group.id} lists ${path}, which has no colour.`)
      if (membership.has(path)) errors.push(`${path} is in two groups.`)
      membership.set(path, group.id)
    }
    if (group.variantOf && !groupById(project, group.variantOf)) errors.push(`Group ${group.id} is a variant of a missing group ${group.variantOf}.`)
  }
  for (const [path, color] of Object.entries(colors)) {
    if (!membership.has(path)) errors.push(`${path} belongs to no group.`)
    for (const key of keys) if (!HEX.test(color.values?.[key] ?? '')) errors.push(`${path} needs a lowercase #rrggbb value for ${key}.`)
    for (const key of Object.keys(color.values ?? {})) if (!keys.includes(key)) errors.push(`${path} has a value for ${key}, which is not a theme of this palette.`)
    if (color.alpha !== undefined && !(color.alpha >= 0 && color.alpha <= 1)) errors.push(`${path} has an alpha outside 0–1.`)
    for (const [key, point] of Object.entries(color.coordinates ?? {})) {
      if (!keys.includes(key) || !['oklch', 'cielch'].includes(point?.space) || !Array.isArray(point.lch) || point.lch.length !== 3 || point.lch.some(n => !Number.isFinite(n))) errors.push(`${path} has invalid coordinates for ${key}.`)
    }
  }
  const ramps = project.palette.groups.filter(group => group.kind === 'ramp' && !group.alpha)
  const stepSets = new Map()
  for (const ramp of ramps) { const set = ramp.members.map(lastSegment).join(','); stepSets.set(set, [...(stepSets.get(set) ?? []), ramp.id]) }
  if (stepSets.size > 1) {
    // A project whose rules ask every ramp to have the same steps refuses what is otherwise a warning.
    const strict = project.rules.some(rule => rule.type === 'same-steps')
    const common = [...stepSets].sort((a, b) => b[1].length - a[1].length)[0][0]
    for (const [set, ids] of stepSets) if (set !== common) (strict ? errors : warnings).push(`${ids.join(', ')} ${ids.length === 1 ? 'has' : 'have'} different steps from the other ramps.`)
  }
  const roles = allRoles(project)
  for (const [path, role] of Object.entries(project.roles)) {
    if (role.kind != null && !KINDS.includes(role.kind)) errors.push(`${path} has an unknown kind.`)
    for (const [theme, binding] of Object.entries(role.bindings)) {
      if (theme !== SHARED && !themes.includes(theme)) errors.push(`${path} binds ${theme}, which is not a theme.`)
      if ('palette' in binding && !own(colors, binding.palette)) errors.push(`${path} (${theme}) needs ${binding.palette}, which the palette does not have.`)
      if ('role' in binding && !roles.has(binding.role)) errors.push(`${path} (${theme}) refers to a missing role ${binding.role}.`)
      if ('value' in binding && !HEX.test(binding.value)) errors.push(`${path} (${theme}) needs a lowercase #rrggbb value.`)
    }
    for (const theme of themes) if (!role.bindings[theme] && !role.bindings[SHARED]) errors.push(`${path} has no binding in ${theme}.`)
    for (const [theme, opacity] of Object.entries(role.opacity ?? {})) if (!(opacity >= 0 && opacity <= 1)) errors.push(`${path} has an opacity outside 0–1 in ${theme}.`)
  }
  if (new Set(project.rules.map(rule => rule.id)).size !== project.rules.length) errors.push('Rules need distinct ids.')
  for (const rule of project.rules) {
    if (rule.type === 'same-steps') continue
    if (rule.type === 'palette-only') {
      for (const [path, role] of Object.entries(project.roles)) for (const [theme, binding] of Object.entries(role.bindings)) {
        if (!('palette' in binding)) errors.push(`${path} (${theme}) must be bound to a palette step: rule ${rule.id}.`)
      }
      continue
    }
    if (rule.type !== 'hue-family') { errors.push(`Rule ${rule.id} has an unknown type.`); continue }
    if (rule.fixedLines) {
      for (const template of rule.fixedLines) if (!own(rule.lines, template)) errors.push(`${rule.id}: ${template} may name a fixed colour but is not a line.`)
      for (const [template, targets] of Object.entries(rule.lines)) {
        if (rule.fixedLines.includes(template)) continue
        for (const [theme, target] of Object.entries(targets)) if (!target.startsWith(`${HUE}/`)) errors.push(`${template} (${theme}) must keep its own hue: rule ${rule.id}.`)
      }
    }
    for (const [template, kind] of Object.entries(rule.kinds ?? {})) {
      if (!own(rule.lines, template)) errors.push(`${rule.id}: ${template} has a kind but is not a line.`)
      if (!KINDS.includes(kind)) errors.push(`${rule.id}: ${template} has an unknown kind.`)
    }
    for (const [template, targets] of Object.entries(rule.lines)) {
      if (!template.includes(HUE)) errors.push(`${rule.id}: ${template} does not name {hue}.`)
      for (const theme of themes) if (!targets[theme] && !targets[SHARED]) errors.push(`${rule.id}: ${template} has no target in ${theme}.`)
      for (const [theme, target] of Object.entries(targets)) for (const hue of target.includes(HUE) ? ruleHues(project, rule) : ['']) {
        const path = target.replaceAll(HUE, hue)
        if (!own(colors, path)) errors.push(`${rule.id}: ${template} (${theme}) needs ${path}, which the palette does not have.`)
      }
    }
  }
  for (const collection of project.figma?.collections ?? []) {
    if (!collection.name?.trim() || !['palette', 'roles', 'both'].includes(collection.holds)) errors.push('Each Figma collection needs a name and holds a palette, roles or both.')
    for (const [key, mode] of Object.entries(collection.modes ?? {})) {
      if (key !== SHARED && !themes.includes(key)) errors.push(`Figma collection ${collection.name} gives a mode to ${key}, which is not a theme.`)
      if (!String(mode).trim()) errors.push(`Figma collection ${collection.name} needs mode names.`)
    }
  }
  if (!errors.length) for (const [path] of roles) for (const theme of themes) {
    try { resolveRole(project, path, theme, roles) } catch (error) { errors.push(/** @type {Error} */ (error).message) }
  }
  return { errors: [...new Set(errors)], warnings }
}

/** @param {Project} project */
export function assertValid(project) {
  const { errors } = validateProject(project)
  if (errors.length) throw new Error(errors.join('\n'))
  return project
}

// Edits. Each returns a new project and leaves the input untouched; callers
// validate when they need to.

const clone = (/** @type {Project} */ project) => structuredClone(project)

/** Set a colour in one theme (every theme for a shared palette). A plain HEX
 * edit drops the theme's stored coordinate; an LCH edit passes it.
 * @param {Project} project @param {string} path @param {string} theme @param {string} hex @param {Coordinate|null} [coordinate] */
export function setColor(project, path, theme, hex, coordinate = null) {
  if (!own(project.palette.colors, path)) throw new Error(`Unknown colour: ${path}.`)
  const next = clone(project)
  const color = next.palette.colors[path]
  const key = valueKey(project, theme)
  color.values[key] = hex.toLowerCase()
  const coordinates = { ...(color.coordinates ?? {}) }
  if (coordinate) coordinates[key] = structuredClone(coordinate)
  else delete coordinates[key]
  if (Object.keys(coordinates).length) color.coordinates = coordinates
  else delete color.coordinates
  return next
}

/** @param {Project} project @param {string} path @param {string} theme @param {Binding} binding */
export function bindRole(project, path, theme, binding) {
  if (!own(project.roles, path)) throw new Error(`Unknown role: ${path}.`)
  const next = clone(project)
  next.roles[path].bindings[theme] = structuredClone(binding)
  return next
}

/** @param {Project} project @param {string} ruleId @param {string} template @param {string} theme @param {string} target */
export function setRuleLine(project, ruleId, template, theme, target) {
  const next = clone(project)
  const rule = hueFamilies(next).find(item => item.id === ruleId)
  if (!rule || !own(rule.lines, template)) throw new Error(`Unknown rule line: ${ruleId} ${template}.`)
  rule.lines[template][theme] = target
  return next
}

/** Duplicate a ramp under a new group id, with its values and coordinates.
 * @param {Project} project @param {string} id @param {string} fromId */
export function addRamp(project, id, fromId) {
  const from = groupById(project, fromId)
  if (!from || from.kind !== 'ramp') throw new Error('Select a ramp to duplicate.')
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(id) || groupById(project, id)) throw new Error('Use a new group name of letters, numbers and hyphens.')
  const next = clone(project)
  const members = from.members.map(path => `${id}/${lastSegment(path)}`)
  from.members.forEach((path, i) => { next.palette.colors[members[i]] = structuredClone(project.palette.colors[path]) })
  next.palette.groups.push({ id, kind: 'ramp', members })
  return next
}

/** Add a step to every opaque ramp, at its place in each ramp's order.
 * @param {Project} project @param {string} step @param {(group:string, key:string)=>string} valueFor */
export function addStep(project, step, valueFor) {
  if (!/^\d+(?:\.\d+)?$/.test(step)) throw new Error('Use a numbered step.')
  const next = clone(project)
  const keys = project.palette.themed ? themeIds(project) : [SHARED]
  for (const group of next.palette.groups.filter(group => group.kind === 'ramp' && !group.alpha)) {
    if (group.members.some(path => lastSegment(path) === step)) throw new Error('That step already exists.')
    const path = `${group.id}/${step}`
    next.palette.colors[path] = { values: Object.fromEntries(keys.map(key => [key, valueFor(group.id, key).toLowerCase()])) }
    const index = group.members.findIndex(member => Number(lastSegment(member)) > Number(step))
    group.members.splice(index < 0 ? group.members.length : index, 0, path)
  }
  return next
}

const ROLE_PATH = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*$/i

/** Add a role, bound in every theme to one binding.
 * @param {Project} project @param {string} path @param {Binding} binding @param {RoleKind|null} [kind] */
export function addRole(project, path, binding, kind = null) {
  if (!ROLE_PATH.test(path)) throw new Error('Name the role with letters, numbers and hyphens, its levels split by “/”.')
  if (allRoles(project).has(path)) throw new Error(`${path} is already a role.`)
  if (kind !== null && !KINDS.includes(kind)) throw new Error('Unknown kind.')
  const next = clone(project)
  next.roles[path] = { bindings: { [SHARED]: structuredClone(binding) }, kind }
  return next
}

/** Remove a role; refused while another role follows it.
 * @param {Project} project @param {string} path */
export function removeRole(project, path) {
  if (!own(project.roles, path)) throw new Error(allRoles(project).has(path) ? `${path} is made by a hue-family rule; change the rule instead.` : `Unknown role: ${path}.`)
  const followers = [...allRoles(project)].filter(([other, role]) => other !== path && Object.values(role.bindings).some(binding => 'role' in binding && binding.role === path)).map(([other]) => other)
  if (followers.length) throw new Error(`${followers.join(', ')} ${followers.length === 1 ? 'follows' : 'follow'} ${path}. Bind ${followers.length === 1 ? 'it' : 'them'} elsewhere first.`)
  const next = clone(project)
  delete next.roles[path]
  return next
}

/** Remove colours; refused while a role, rule or the remaining palette needs them.
 * @param {Project} project @param {string[]} paths */
export function removeColors(project, paths) {
  const gone = new Set(paths)
  const next = clone(project)
  for (const path of gone) delete next.palette.colors[path]
  for (const group of next.palette.groups) group.members = group.members.filter(path => !gone.has(path))
  next.palette.groups = next.palette.groups.filter(group => group.members.length)
  const { errors } = validateProject(next)
  if (errors.length) throw new Error(`Still in use: ${errors[0]}`)
  return next
}

// Changes are the difference between two projects, not a patch format. Every
// modelled property counts: an edit that changes no HEX value or binding, such
// as an opacity, is still a change.

/** @typedef {{type:'color', path:string, key:string, before:string|null, after:string|null}|
 *   {type:'coordinate', path:string, key:string}|
 *   {type:'role', path:string, theme:string, before:Binding|null, after:Binding|null}|
 *   {type:'rule', rule:string, template:string, theme:string, before:string|null, after:string|null}|
 *   {type:'group', id:string, change:'added'|'removed'}|
 *   {type:'property', of:'project'|'theme'|'group'|'color'|'role'|'rule', id:string, property:string, before:unknown, after:unknown}} Change */

const json = value => JSON.stringify(value ?? null)
const union = (a, b) => new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])
const byId = list => Object.fromEntries((list ?? []).map(item => [item.id, item]))

/** @param {Project} base @param {Project} next @returns {Change[]} */
export function diffProjects(base, next) {
  /** @type {Change[]} */
  const changes = []
  /** Report every property of two records but the ones handled in detail. */
  const properties = (of, id, a, b, skip = []) => {
    for (const property of union(a, b)) {
      if (skip.includes(property) || json(a?.[property]) === json(b?.[property])) continue
      changes.push({ type: 'property', of, id, property, before: a?.[property] ?? null, after: b?.[property] ?? null })
    }
  }
  properties('project', '', { name: base.name, themed: base.palette.themed }, { name: next.name, themed: next.palette.themed })
  const baseThemes = byId(base.themes), nextThemes = byId(next.themes)
  properties('project', '', { themes: base.themes.map(t => t.id) }, { themes: next.themes.map(t => t.id) })
  for (const id of union(baseThemes, nextThemes)) properties('theme', id, baseThemes[id], nextThemes[id], ['id'])

  const baseGroups = byId(base.palette.groups), nextGroups = byId(next.palette.groups)
  for (const id of union(baseGroups, nextGroups)) {
    if (!baseGroups[id]) changes.push({ type: 'group', id, change: 'added' })
    else if (!nextGroups[id]) changes.push({ type: 'group', id, change: 'removed' })
    else properties('group', id, baseGroups[id], nextGroups[id], ['id'])
  }
  for (const path of union(base.palette.colors, next.palette.colors)) {
    const before = base.palette.colors[path], after = next.palette.colors[path]
    for (const key of union(before?.values, after?.values)) {
      const a = before?.values[key] ?? null, b = after?.values[key] ?? null
      if (a !== b) changes.push({ type: 'color', path, key, before: a, after: b })
    }
    for (const key of union(before?.coordinates, after?.coordinates)) {
      if (json(before?.coordinates?.[key]) !== json(after?.coordinates?.[key])) changes.push({ type: 'coordinate', path, key })
    }
    if (before && after) properties('color', path, before, after, ['values', 'coordinates'])
  }
  for (const path of union(base.roles, next.roles)) {
    const before = base.roles[path], after = next.roles[path]
    for (const theme of union(before?.bindings, after?.bindings)) {
      if (json(before?.bindings[theme]) !== json(after?.bindings[theme])) changes.push({ type: 'role', path, theme, before: before?.bindings[theme] ?? null, after: after?.bindings[theme] ?? null })
    }
    properties('role', path, before ?? {}, after ?? {}, ['bindings'])
  }
  const baseRules = byId(base.rules), nextRules = byId(next.rules)
  for (const id of union(baseRules, nextRules)) {
    const before = baseRules[id], after = nextRules[id]
    for (const template of union(before?.lines, after?.lines)) for (const theme of union(before?.lines?.[template], after?.lines?.[template])) {
      const a = before?.lines?.[template]?.[theme] ?? null, b = after?.lines?.[template]?.[theme] ?? null
      if (a !== b) changes.push({ type: 'rule', rule: id, template, theme, before: a, after: b })
    }
    properties('rule', id, before ?? {}, after ?? {}, ['id', 'lines'])
  }
  return changes
}
