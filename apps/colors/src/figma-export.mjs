// Any project as Figma's native variable files (PLAN.md §6): one DTCG document
// per collection and mode, for Variables → Import mode. Where each colour and
// role goes is the project's Figma layout — the one it was imported from,
// Stylos's, or the default: `palette` with a mode per theme (one mode when the
// palette is shared) and `color` with a mode per theme. Roles keep real
// aliases, by variable and collection name; opacity is a composed colour.
// Stylos's own export (figma-dtcg.mjs) and its plugin transfer stay as they are.

import { SHARED, allRoles, colorValue, valueKey } from './project.mjs'

/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {import('./project.mjs').FigmaCollection} FigmaCollection */
/** @typedef {import('./project.mjs').FigmaLayout} FigmaLayout */
/** @typedef {{collection:string, mode:string, name:string, count:number, document:Record<string, any>}} FigmaFile */

const SCOPES = {
  background: ['FRAME_FILL'], surface: ['FRAME_FILL', 'SHAPE_FILL'], text: ['TEXT_FILL'], border: ['STROKE_COLOR'], shadow: ['EFFECT_COLOR'],
}
const PALETTE_SCOPES = ['ALL_FILLS', 'STROKE_COLOR', 'EFFECT_COLOR']
const holdsPalette = (/** @type {FigmaCollection} */ c) => c.holds === 'palette' || c.holds === 'both'
const holdsRoles = (/** @type {FigmaCollection} */ c) => c.holds === 'roles' || c.holds === 'both'
const slug = (/** @type {string} */ text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mode'

/** @param {string} hex @param {number} [alpha] */
const value = (hex, alpha = 1) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), alpha, hex })

/** The default layout of a project made in Colors. @param {Project} project @returns {FigmaLayout} */
export function defaultLayout(project) {
  const keys = project.palette.themed ? project.themes : [{ id: SHARED, name: 'Value' }]
  return { collections: [
    { name: 'palette', holds: 'palette', modes: Object.fromEntries(keys.map(theme => [theme.id, theme.name])) },
    { name: 'color', holds: 'roles', modes: Object.fromEntries(project.themes.map(theme => [theme.id, theme.name])) },
  ] }
}

/** @param {Project} project */
export const layoutOf = project => project.figma ?? defaultLayout(project)

/** Where a project's colours and roles go, theme by theme.
 * @param {Project} project */
export function placement(project) {
  const collections = layoutOf(project).collections
  const palettes = collections.filter(holdsPalette)
  const roleCollections = collections.filter(holdsRoles)
  const covers = (/** @type {FigmaCollection} */ c, /** @type {string} */ theme) => Object.hasOwn(c.modes, theme) || Object.hasOwn(c.modes, SHARED)
  /** The collection a palette colour is in for a theme. @param {string} path @param {string} theme */
  function paletteFor(path, theme) {
    const group = project.palette.groups.find(each => each.members.includes(path))?.id ?? ''
    const candidates = palettes.filter(c => covers(c, theme))
    return candidates.find(c => c.groups?.includes(group)) ?? candidates.find(c => !c.groups) ?? candidates[0] ?? null
  }
  /** The collection a role is in. @param {string} path @param {string|null} rule */
  function roleFor(path, rule) {
    return roleCollections.find(c => rule ? c.rules?.includes(rule) : c.roles?.includes(path))
      ?? roleCollections.find(c => !c.roles && !c.rules) ?? roleCollections[0] ?? null
  }
  return { collections, paletteFor, roleFor }
}

/** The project's Figma files, one per collection and mode.
 * @param {Project} project @returns {FigmaFile[]} */
export function createProjectFigmaFiles(project) {
  const { collections, paletteFor, roleFor } = placement(project)
  const roles = allRoles(project)
  /** @type {FigmaFile[]} */
  const files = []
  /** A collection's tokens in one theme. @param {import('./project.mjs').FigmaCollection} collection @param {string} theme */
  function tokensOf(collection, theme) {
    /** @type {[string, Record<string, any>][]} */
    const tokens = []
    if (holdsPalette(collection)) for (const group of project.palette.groups) for (const path of group.members) {
      if (paletteFor(path, theme) !== collection) continue
      const color = project.palette.colors[path]
      const hex = color.values[valueKey(project, theme)]
      tokens.push([path, { $type: 'color', $value: value(hex, color.alpha ?? 1), ...(color.description ? { $description: color.description } : {}),
        $extensions: { 'com.figma.scopes': PALETTE_SCOPES } }])
    }
    if (holdsRoles(collection)) for (const [path, role] of roles) {
      if (roleFor(path, role.generated) !== collection) continue
      const binding = role.bindings[theme] ?? role.bindings[SHARED]
      const opacity = role.opacity?.[theme] ?? 1
      /** @type {Record<string, any>} */
      const extensions = { 'com.figma.scopes': role.kind ? SCOPES[role.kind] : ['ALL_SCOPES'] }
      /** @type {{targetVariableName:string, targetVariableSetName:string}|null} */
      let alias = null
      let hex = ''
      let alpha = opacity
      if ('palette' in binding) {
        const target = paletteFor(binding.palette, theme)
        alias = { targetVariableName: binding.palette, targetVariableSetName: target?.name ?? '' }
        hex = /** @type {string} */ (colorValue(project, binding.palette, theme))
        alpha = opacity * (project.palette.colors[binding.palette].alpha ?? 1)
      } else if ('role' in binding) {
        const target = roles.get(binding.role)
        alias = { targetVariableName: binding.role, targetVariableSetName: roleFor(binding.role, target?.generated ?? null)?.name ?? '' }
        hex = resolveHex(project, roles, binding.role, theme)
      } else hex = binding.value
      if (alias && opacity === 1) extensions['com.figma.aliasData'] = alias
      else if (alias) extensions['com.figma.composedColor'] = { colorArg: { type: 'alias', alias }, opacityArg: { type: 'number', value: opacity * 100 } }
      tokens.push([path, { $type: 'color', $value: value(hex, alpha), ...(role.description ? { $description: role.description } : {}), $extensions: extensions }])
    }
    return tokens
  }
  /** @param {import('./project.mjs').FigmaCollection} collection @param {string} mode @param {[string, Record<string, any>][]} tokens */
  function file(collection, mode, tokens) {
    const document = { $extensions: { 'com.figma.modeName': mode } }
    for (const [path, token] of tokens) {
      const parts = path.split('/')
      /** @type {Record<string, any>} */
      let node = document
      for (const part of parts.slice(0, -1)) node = node[part] ??= {}
      node[parts.at(-1) ?? ''] = token
    }
    const name = mode === collection.name ? `${collection.name}.tokens.json` : `${collection.name}.${slug(mode.startsWith(`${collection.name}.`) ? mode.slice(collection.name.length + 1) : mode)}.tokens.json`
    files.push({ collection: collection.name, mode, name, count: tokens.length, document })
  }
  for (const collection of collections) for (const [key, mode] of Object.entries(collection.modes)) {
    if (key !== SHARED) { file(collection, mode, tokensOf(collection, key)); continue }
    // One mode in Figma holds what every theme has in common. Once its
    // contents differ by theme, the collection takes a mode per theme rather
    // than losing an edit.
    const byTheme = project.themes.map(theme => ({ theme, tokens: tokensOf(collection, theme.id) }))
    // An alias is the same token whatever colour it resolves to in a theme.
    const meaning = (/** @type {[string, Record<string, any>][]} */ tokens) => JSON.stringify(tokens.map(([path, token]) =>
      [path, token.$extensions['com.figma.aliasData'] || token.$extensions['com.figma.composedColor'] ? { ...token, $value: null } : token]))
    const same = byTheme.every(item => meaning(item.tokens) === meaning(byTheme[0].tokens))
    if (same) file(collection, mode, byTheme[0].tokens)
    else for (const item of byTheme) file(collection, item.theme.name, item.tokens)
  }
  return files
}

/** @param {Project} project @param {ReturnType<typeof allRoles>} roles @param {string} path @param {string} theme */
function resolveHex(project, roles, path, theme) {
  for (let current = path, hops = 0; hops < 64; hops++) {
    const role = roles.get(current)
    const binding = role?.bindings[theme] ?? role?.bindings[SHARED]
    if (!binding) break
    if ('value' in binding) return binding.value
    if ('palette' in binding) return /** @type {string} */ (colorValue(project, binding.palette, theme))
    current = binding.role
  }
  throw new Error(`${path} (${theme}) does not resolve.`)
}
