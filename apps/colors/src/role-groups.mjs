// The role tree (PLAN.md §5): roles grouped by their paths, for any project.
// Area, section and family come from path segments; a family with two or more
// state words is a row with a column per state. Stylos's surfaces are one case
// of this, not a layout of their own.

/** @typedef {{path:string, generated:string|null}} Role */
/** @typedef {{name:string, roles:Role[], states:string[]|null}} Family */
/** @typedef {{name:string, states:string[], families:Family[]}} Section */
/** @typedef {{area:string, sections:Section[]}} Area */

/** State words, in the order their columns take. */
export const STATES = ['default', 'rest', 'hover', 'hovered', 'active', 'pressed', 'focus', 'focused', 'selected', 'checked', 'visited', 'disabled']

/** @param {string} value */
export function roleLabel(value) {
  return value.split('/').map(part => part.replaceAll('-', ' ').replace(/^./, letter => letter.toUpperCase())).join(' / ')
}

/** Segments every path shares at the start, which group nothing: `app/` in
 * `app/background/…`. A path is never reduced below two segments.
 * @param {string[]} paths */
function sharedPrefix(paths) {
  if (!paths.length) return 0
  const split = paths.map(path => path.split('/'))
  let depth = 0
  while (split.every(parts => parts.length - depth > 2 && parts[depth] === split[0][depth])) depth++
  return depth
}

/** Group roles into areas, sections and families; states stay together in
 * one row. `special` picks the roles hue-family rules make; the filter matches
 * any part of a path.
 * @param {Role[]} roles @param {boolean} special @param {string} [filter] @returns {Area[]} */
export function groupRoles(roles, special, filter = '') {
  const chosen = roles.filter(role => Boolean(role.generated) === special)
  const depth = sharedPrefix(chosen.map(role => role.path))
  const needle = filter.toLowerCase()
  /** @type {Map<string, Map<string, Map<string, Role[]>>>} */
  const areas = new Map()
  for (const role of chosen) {
    if (!role.path.toLowerCase().includes(needle)) continue
    const parts = role.path.split('/').slice(depth)
    const parent = parts.slice(0, -1)
    const area = parts[0]
    const section = parent.length >= 3 ? parent[1] : ''
    const family = parent.slice(section ? 2 : 1).join('/')
    if (!areas.has(area)) areas.set(area, new Map())
    const sections = /** @type {Map<string, Map<string, Role[]>>} */ (areas.get(area))
    if (!sections.has(section)) sections.set(section, new Map())
    const families = /** @type {Map<string, Role[]>} */ (sections.get(section))
    families.set(family, [...(families.get(family) ?? []), role])
  }
  const stateOf = (/** @type {Role} */ role) => role.path.split('/').at(-1) ?? ''
  return [...areas].map(([area, sections]) => ({
    area,
    sections: [...sections].map(([name, families]) => {
      // Words every family of a section starts with name none of them: Stylos's `special/`.
      const names = [...families.keys()]
      const common = names.length > 1 && names.every(each => each.includes('/')) ? sharedPrefix(names.map(each => `${each}/x`)) : 0
      const list = [...families].map(([family, members]) => {
        const states = members.filter(role => STATES.includes(stateOf(role)))
        const row = states.length >= 2 && states.length === members.length
        return {
          name: family.split('/').slice(common).join('/'),
          roles: row ? [...members].sort((a, b) => STATES.indexOf(stateOf(a)) - STATES.indexOf(stateOf(b))) : members,
          states: row ? members.map(stateOf).sort((a, b) => STATES.indexOf(a) - STATES.indexOf(b)) : null,
        }
      })
      const states = STATES.filter(state => list.some(family => family.states?.includes(state)))
      return { name, states, families: list.map(family => family.states ? { ...family, states } : family) }
    }),
  }))
}
