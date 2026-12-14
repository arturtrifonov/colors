// Editing a project against the one that was opened (its base). Pure: the
// Svelte editor keeps these results in its history. A theme-level edit that
// lands back on the base form returns the base form, so an undone change is
// no change at all.

import { SHARED, allRoles, bindRole, groupById, hueFamilies, lastSegment, removeColors, removeRole, setColor, setRuleLine, themeIds } from './project.mjs'

/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {import('./project.mjs').Binding} Binding */

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
/** @param {Record<string, any>} bindings @param {string} theme */
const effective = (bindings, theme) => bindings?.[theme] ?? bindings?.[SHARED] ?? null

/** Replace a theme-keyed record with the base's when every theme resolves alike. */
function tidy(project, current, base) {
  return base && themeIds(project).every(theme => same(effective(current, theme), effective(base, theme))) ? structuredClone(base) : current
}

/** @param {Project} project @param {Project} base @param {string} path @param {string} theme @param {Binding} binding */
export function assignRole(project, base, path, theme, binding) {
  const next = bindRole(project, path, theme, binding)
  next.roles[path].bindings = tidy(next, next.roles[path].bindings, base.roles[path]?.bindings)
  return next
}

/** Set a role's preview kind; null clears it. A kind set back to the opened
 * one is no change, as the difference compares values. @param {Project} project @param {string} path @param {import('./project.mjs').RoleKind|null} kind */
export function setRoleKind(project, path, kind) {
  if (!project.roles[path]) throw new Error(`Unknown role: ${path}.`)
  const next = structuredClone(project)
  next.roles[path].kind = kind ?? null
  return next
}

/** @param {Project} project @param {Project} base @param {string} path @param {string} [theme] */
export function revertRole(project, base, path, theme) {
  const source = base.roles[path]
  // A role added since the project was opened is reverted by removing it,
  // and one deleted since comes back whole, whichever theme is reverted.
  if (!source) return removeRole(project, path)
  if (!theme || !project.roles[path]) return { ...structuredClone(project), roles: { ...structuredClone(project.roles), [path]: structuredClone(source) } }
  return assignRole(project, base, path, theme, effective(source.bindings, theme))
}

/** @param {Project} project @param {Project} base @param {string} ruleId @param {string} template @param {string} theme @param {string} target */
export function assignRuleLine(project, base, ruleId, template, theme, target) {
  const next = setRuleLine(project, ruleId, template, theme, target)
  const rule = hueFamilies(next).find(item => item.id === ruleId)
  const source = hueFamilies(base).find(item => item.id === ruleId)?.lines[template]
  // A theme's own target overrides a shared `*` one; the other themes keep it.
  rule.lines[template] = tidy(next, rule.lines[template], source)
  return next
}

/** @param {Project} project @param {Project} base @param {string} ruleId @param {string} template @param {string} [theme] */
export function revertRuleLine(project, base, ruleId, template, theme) {
  const source = hueFamilies(base).find(item => item.id === ruleId)?.lines[template]
  if (!source) throw new Error(`${template} is not in the opened project.`)
  if (!theme) {
    const next = structuredClone(project)
    hueFamilies(next).find(item => item.id === ruleId).lines[template] = structuredClone(source)
    return next
  }
  return assignRuleLine(project, base, ruleId, template, theme, effective(source, theme))
}

/** The group a colour is in. @param {Project} project @param {string} path */
export function groupOf(project, path) {
  return project.palette.groups.find(group => group.members.includes(path)) ?? null
}

/** Remove an addition: a whole new group, or a new step from every ramp.
 * Source colours are never removed. @param {Project} project @param {Project} base @param {string} path */
export function removeAddition(project, base, path) {
  const group = groupOf(project, path)
  if (!group) throw new Error(`Unknown colour: ${path}.`)
  const newGroup = !groupById(base, group.id)
  const step = lastSegment(path)
  const paths = newGroup ? group.members
    : project.palette.groups.filter(each => each.kind === 'ramp').flatMap(each => each.members).filter(member => lastSegment(member) === step && !base.palette.colors[member])
  if (!paths.length || paths.some(member => base.palette.colors[member])) throw new Error('Only new rows and steps can be removed.')
  try {
    return { project: removeColors(project, paths), newGroup }
  } catch {
    throw new Error(`A role or scale line uses this ${newGroup ? 'row' : 'step'}. Assign it elsewhere first.`)
  }
}

/** Revert one colour in one theme to the opened value, or remove it if it is new.
 * @param {Project} project @param {Project} base @param {string} path @param {string} theme */
export function revertColor(project, base, path, theme) {
  const source = base.palette.colors[path]
  if (!source) return removeAddition(project, base, path).project
  const key = project.palette.themed ? theme : SHARED
  const next = setColor(project, path, theme, source.values[key], source.coordinates?.[key] ?? null)
  return next
}

/** Roles whose own palette binding in a theme is this colour. @param {Project} project @param {string} path @param {string} theme */
export function dependentRoles(project, path, theme) {
  return [...allRoles(project)].filter(([, role]) => {
    const binding = effective(role.bindings, theme)
    return binding && 'palette' in binding && binding.palette === path
  }).map(([rolePath, role]) => ({ path: rolePath, generated: role.generated }))
}
