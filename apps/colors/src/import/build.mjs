// Makes a Colors project of token documents (PLAN.md §3): Figma's native
// variable export or plain DTCG goes in, a `colors-project` document comes
// out, with what the import could not settle as questions. Errors stop the
// import: nothing is made of files whose references do not resolve. Questions
// do not: the project is made. The review (PLAN.md §4) answers them as
// overrides of what was recognised — names, preview kinds, families kept as
// roles — passed back in here, so a file added later keeps the answers given.
// No filesystem or browser APIs: the caller hands in parsed documents.

import { FORMAT, HUE, SHARED, VERSION, hueFamilies, validateProject } from '../project.mjs'
import { analyse, kindOf } from './infer.mjs'
import { readDocuments } from './read.mjs'

/** @typedef {import('../project.mjs').Project} Project */
/** @typedef {import('../project.mjs').Binding} Binding */
/** @typedef {import('./read.mjs').TokenFile} TokenFile */
/** @typedef {import('../project.mjs').RoleKind} RoleKind */
/** Roles and rule lines (templates with `{hue}`) without a preview kind.
 * @typedef {{type:'collection-name', collection:string, message:string}|{type:'kind', roles:string[], lines:string[], message:string}} Question */
/** A family of roles repeated for every hue, as a rule or kept as roles.
 * @typedef {{id:string, templates:string[], hues:string[], folded:boolean}} Family */
/** What the person answered in the review. Kinds are keyed by role path or by
 * a rule line's template; a family is kept as roles when any of its templates
 * is in `keepRoles`.
 * @typedef {{name?:string, themes?:Record<string,string>, collections?:Record<string,string>, kinds?:Record<string,RoleKind>, keepRoles?:string[]}} Overrides */
/** @typedef {{project:Project|null, errors:string[], warnings:string[], questions:Question[], summary:ReturnType<typeof analyse>['summary'],
 *   files:{name:string, mode:string|null, collection:string|null}[], themes:{id:string, name:string, mode:string}[], families:Family[]}} ImportResult */

const WORD = /[\s._-]+/
const parentOf = (/** @type {string} */ path) => path.split('/').slice(0, -1).join('/')
const slug = (/** @type {string} */ text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const json = (/** @type {unknown} */ value) => JSON.stringify(value)
const colorTokens = (/** @type {TokenFile} */ file) => [...file.tokens].filter(([, token]) => token.type === 'color')

/** Theme names from mode names. Words every mode shares at the start or the
 * end are not the theme: `color.light` is Light, `Dark Mode` is Dark.
 * @param {string[]} modes @returns {{id:string, name:string, mode:string}[]} */
export function themesOf(modes) {
  const words = modes.map(mode => mode.split(WORD).filter(Boolean))
  const same = (/** @type {(w:string[]) => string|undefined} */ pick) => words.every(w => pick(w)?.toLowerCase() === pick(words[0])?.toLowerCase())
  let head = 0, tail = 0
  if (modes.length > 1) {
    const shortest = Math.min(...words.map(w => w.length))
    while (head < shortest - 1 && same(w => w[head])) head++
    while (tail < shortest - 1 - head && same(w => w.at(-1 - tail))) tail++
  }
  const used = new Set([SHARED])
  return modes.map((mode, i) => {
    const kept = words[i].slice(head, words[i].length - tail).join(' ') || mode
    const base = slug(kept) || 'theme'
    let id = base
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`
    used.add(id)
    return { id, name: kept.charAt(0).toUpperCase() + kept.slice(1), mode }
  })
}

/** @param {{name:string, document:any}[]} inputs @param {Overrides} [overrides] @returns {ImportResult} */
export function importProject(inputs, overrides = {}) {
  return buildProject(readDocuments(inputs), overrides)
}

/** Recognition depends on the files alone; answers are applied on top of it,
 * so a review that changes only answers does not read the files again. */
const analyses = new WeakMap()

/** @param {TokenFile[]} files @param {Overrides} [overrides] @returns {ImportResult} */
export function buildProject(files, overrides = {}) {
  const name = overrides.name?.trim() || 'Imported colours'
  const kindAnswers = overrides.kinds ?? {}
  if (!analyses.has(files)) analyses.set(files, analyse(files))
  const { summary, collections, target } = analyses.get(files)
  const errors = summary.issues.filter(issue => issue.level === 'error').map(issue => issue.message)
  const warnings = summary.issues.filter(issue => issue.level !== 'error').map(issue => issue.message)
  /** @type {Question[]} */
  const questions = []
  /** @type {ImportResult['themes']} */
  let themes = []
  /** @type {Family[]} */
  let families = []
  const owners = new Map(collections.flatMap(c => c.files.map(file => [file, c.id])))
  const read = files.map(file => ({ name: file.name, mode: file.mode, collection: owners.get(file) ?? null }))
  /** @returns {ImportResult} */
  const done = (/** @type {Project|null} */ project) => ({ project: errors.length ? null : project, errors: [...new Set(errors)], warnings: [...new Set(warnings)], questions, summary, files: read, themes, families })
  /** @typedef {(typeof collections)[number]} Collection */

  const roleCollections = collections.filter(c => c.kind === 'roles' || c.kind === 'mixed')
  // A mixed collection holds both: its literals are palette colours, its references roles.
  const paletteCollections = collections.filter(c => c.kind === 'palette' || c.kind === 'mixed')
  if (!roleCollections.length && !paletteCollections.length) {
    errors.push('The files hold no colours.')
    return done(null)
  }
  const skipped = collections.reduce((sum, c) => sum + c.other, 0)
  if (skipped) warnings.push(`${skipped} token(s) that are not colours are left out.`)

  // Themes are the modes of the role collection with most of them; with no
  // roles, of the palette collection with most of them.
  /** @param {TokenFile} file */
  const keyOf = file => file.mode ?? file.name
  const lead = (roleCollections.length ? roleCollections : paletteCollections).reduce((a, b) => b.files.length > a.files.length ? b : a)
  themes = (lead.files.length === 1 && lead.files[0].mode === null ? [{ id: 'default', name: 'Default', mode: keyOf(lead.files[0]) }]
    : themesOf(lead.files.map(keyOf))).map(theme => ({ ...theme, name: overrides.themes?.[theme.id]?.trim() || theme.name }))
  /** A collection's file for a theme: its only file, or the one of the theme's mode. @param {Collection} c @param {typeof themes[number]} theme */
  const fileFor = (c, theme) => c.files.length === 1 ? c.files[0] : c.files.find(file => keyOf(file) === theme.mode) ?? null
  for (const c of collections.filter(c => c.kind !== 'other' && c.files.length > 1)) {
    if (themes.some(theme => !fileFor(c, theme))) errors.push(`Collection ${c.id} has the modes ${c.modes.join(', ')}; the themes are ${themes.map(t => t.mode).join(', ')}.`)
  }
  if (errors.length) return done(null)

  // Which palette file each theme reads: the one most of its roles land in.
  /** @type {Map<string, TokenFile|null>} */
  const themePalette = new Map()
  const byId = new Map(collections.map(c => [c.id, c]))
  for (const theme of themes) {
    if (!roleCollections.length) { themePalette.set(theme.id, fileFor(lead, theme)); continue }
    /** @type {Map<TokenFile, number>} */
    const votes = new Map()
    for (const set of summary.roles) {
      const own = fileFor(/** @type {Collection} */ (byId.get(set.id)), theme)
      const entry = set.themes.find(item => own && item.mode === keyOf(own))
      const palette = entry?.palette ? byId.get(entry.palette) : null
      const file = palette ? palette.files.find(f => f.mode === entry?.paletteMode) ?? (palette.files.length === 1 ? palette.files[0] : null) : null
      if (file) votes.set(file, (votes.get(file) ?? 0) + set.count)
    }
    themePalette.set(theme.id, [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null)
  }
  const distinct = new Set([...themePalette.values()].filter(Boolean))
  if (distinct.size === 1) for (const theme of themes) themePalette.set(theme.id, [...distinct][0])
  else if (distinct.size > 1) for (const theme of themes) if (!themePalette.get(theme.id)) errors.push(`No palette could be told for the theme ${theme.name}: its roles do not reach one.`)
  // The theme palette: the collections those files belong to, read as one.
  const unit = paletteCollections.filter(c => [...distinct].some(file => c.files.includes(file)))
  const themed = distinct.size > 1 || paletteCollections.some(c => !unit.includes(c) && c.files.length > 1)
  /** The file a palette colour of `c` takes its value from in a theme. @param {Collection} c @param {typeof themes[number]} theme */
  const valueFile = (c, theme) => unit.includes(c) ? /** @type {TokenFile} */ (themePalette.get(theme.id)) : fileFor(c, theme)
  const keys = themed ? themes.map(t => t.id) : [SHARED]
  if (errors.length) return done(null)

  // Palette. A prefix every colour of a collection shares is a namespace, not
  // a group: `colors/blue/500` is `blue/500`, so a ramp's id is its hue.
  /** @type {Project['palette']['colors']} */
  const colors = {}
  /** @type {Project['palette']['groups']} */
  const groups = []
  /** Project paths by collection id and token path. @type {Map<string, Map<string,string>>} */
  const paletteMap = new Map()
  /** Tokens of palette collections that are roles: references, and in a mixed
   * collection the literals that are neither in a ramp nor referred to.
   * @type {[Collection, string][]} */
  const rolesInPalettes = []
  /** What each collection's tokens are referred to by. @type {Map<string, Set<string>>} */
  const referenced = new Map()
  for (const file of files) for (const [, token] of colorTokens(file)) {
    const found = token.alias ? target(token, file, token.hex) : null
    if (found) referenced.set(found.collection.id, new Set([...(referenced.get(found.collection.id) ?? []), found.path]))
  }
  /** The groups each palette collection gave, for the Figma layout. @type {Map<string, string[]>} */
  const groupsBy = new Map()
  for (const members of [unit, ...paletteCollections.filter(c => !unit.includes(c)).map(c => [c])]) {
    if (!members.length) continue
    const first = members[0]
    const analysis = summary.palettes.find(p => p.id === first.id)
    if (!analysis) continue
    const ramped = new Set(analysis.ramps.flatMap(ramp => ramp.steps.map(step => `${ramp.group}/${step}`)))
    const own = (/** @type {string} */ path) => first.kind === 'palette' || ramped.has(path) || (referenced.get(first.id)?.has(path) ?? false)
    const literals = colorTokens(first.files[0]).filter(([, token]) => !token.alias).map(([path]) => path)
    const literal = literals.filter(own)
    for (const [path, token] of colorTokens(first.files[0])) if (token.alias || !own(path)) rolesInPalettes.push([first, path])
    for (const c of members) for (const file of c.files) for (const [path, token] of colorTokens(file)) {
      if (!token.alias && !literals.includes(path)) errors.push(`${path} is only in ${keyOf(file)}; a palette colour needs a value in every theme.`)
    }
    const namespace = analysis.namespace
    let strip = (/** @type {string} */ path) => namespace && path.startsWith(namespace + '/') ? path.slice(namespace.length + 1) : path
    if (new Set(literal.map(strip)).size !== literal.length) strip = path => path
    const map = new Map(literal.map(path => [path, strip(path)]))
    for (const c of members) paletteMap.set(c.id, map)
    for (const path of map.values()) if (colors[path]) errors.push(`${path} is in two palette collections.`)

    const before = groups.length
    const taken = new Set(groups.map(group => group.id))
    const ramps = analysis.ramps.map(ramp => ({ ramp, id: strip(ramp.group) }))
    for (const { ramp, id } of ramps) {
      const base = ramp.variantOf ? ramps.find(other => other.ramp.name === ramp.variantOf?.name) : null
      groups.push({ id, kind: 'ramp', members: ramp.steps.map(step => strip(`${ramp.group}/${step}`)),
        ...(ramp.alpha ? { alpha: true } : {}), ...(base ? { variantOf: base.id } : {}) })
      taken.add(id)
    }
    /** @type {Map<string, string[]>} */
    const loose = new Map()
    for (const path of analysis.loose.filter(own)) {
      const parent = parentOf(strip(path))
      loose.set(parent, [...(loose.get(parent) ?? []), strip(path)])
    }
    for (const [parent, paths] of loose) {
      let id = parent || 'loose'
      for (let n = 2; taken.has(id); n++) id = `${parent || 'loose'}-${n}`
      taken.add(id)
      groups.push({ id, kind: 'loose', members: paths })
    }
    for (const c of members) groupsBy.set(c.id, groups.slice(before).map(group => group.id))

    for (const [path, mapped] of map) {
      /** @type {Record<string,string>} */
      const values = {}
      const alphas = []
      for (const theme of themed ? themes : themes.slice(0, 1)) {
        const token = valueFile(first, theme)?.tokens.get(path)
        if (!token || token.alias) { errors.push(`${path} has no value in ${theme.name}.`); continue }
        if (!token.hex) continue // reported by the analysis: not sRGB
        values[themed ? theme.id : SHARED] = token.hex
        alphas.push(token.alpha)
      }
      if (new Set(alphas).size > 1) warnings.push(`${mapped} has a different alpha in each theme; the project keeps ${alphas[0]}.`)
      const description = first.files[0].tokens.get(path)?.description
      colors[mapped] = { values, ...(alphas[0] !== undefined && alphas[0] < 1 ? { alpha: alphas[0] } : {}), ...(description ? { description } : {}) }
    }
  }
  // The editor edits a palette: a project without one could be kept but not opened.
  if (!Object.keys(colors).length) errors.push('The files hold no palette colours: every colour refers to another.')
  if (errors.length) return done(null)

  // Roles: one step of each reference, so a role that follows another role
  // still does.
  /** @type {Project['roles']} */
  const roles = {}
  /** @type {[Collection, string][]} */
  const sources = [...roleCollections.filter(c => c.kind === 'roles').flatMap(c => colorTokens(c.files[0]).map(([path]) => /** @type {[Collection, string]} */ ([c, path]))), ...rolesInPalettes]
  for (const [c, path] of sources) {
    if (roles[path]) { errors.push(`The role ${path} is in two collections.`); continue }
    /** @type {Record<string, Binding>} */
    const bindings = {}
    /** @type {Record<string, number>} */
    const opacity = {}
    for (const theme of themes) {
      const file = paletteCollections.includes(c) ? valueFile(c, theme) : fileFor(c, theme)
      const token = file?.tokens.get(path)
      if (!file || !token) { errors.push(`${path} is missing in ${theme.name}.`); continue }
      const own = () => {
        if (!token.hex) { errors.push(`${path} (${theme.name}) has no value of its own to fall back on.`); return null }
        if (token.alpha < 1 && token.opacity === null) opacity[theme.id] = token.alpha
        return { value: token.hex }
      }
      /** @type {Binding|null} */
      let binding = null
      if (!token.alias) binding = own()
      else {
        const found = target(token, file, token.hex)
        if (!found) continue // reported by the analysis
        const to = found.collection
        const inPalette = paletteMap.get(to.id)?.has(found.path) ?? false
        const expected = inPalette ? valueFile(to, theme) : fileFor(to, theme)
        if (found.file && expected && found.file !== expected) {
          warnings.push(`${path} (${theme.name}) reads ${found.path} from ${keyOf(found.file)}, not from its own theme; it keeps that colour as its own value.`)
          binding = own()
        } else if (inPalette) binding = { palette: /** @type {string} */ (paletteMap.get(to.id)?.get(found.path)) }
        else binding = { role: found.path }
      }
      if (!binding) continue
      bindings[theme.id] = binding
      if (token.alias && token.opacity !== null && token.opacity !== 1) opacity[theme.id] = token.opacity
    }
    const values = Object.values(bindings)
    const shared = themes.length > 1 && values.length === themes.length && values.every(b => json(b) === json(values[0]))
    const first = c.files[0].tokens.get(path)
    const kind = Object.hasOwn(kindAnswers, path) ? kindAnswers[path] : kindOf(path, first?.scopes ?? null).kind
    roles[path] = {
      bindings: shared ? { [SHARED]: values[0] } : bindings,
      ...(Object.keys(opacity).length ? { opacity } : {}),
      kind,
      ...(first?.description ? { description: first.description } : {}),
    }
  }
  if (errors.length) return done(null)

  /** @type {Project} */
  const project = {
    format: FORMAT, version: VERSION, name,
    themes: themes.map(({ id, name }) => ({ id, name })),
    palette: { themed, groups, colors },
    roles,
    rules: [],
    source: {
      kind: 'import',
      format: files.some(file => file.mode !== null) ? 'figma-variables' : 'dtcg',
      modes: Object.fromEntries(themes.map(theme => [theme.id, theme.mode])),
      collections: summary.collections.map(({ id, name, kind, modes }) => ({ id, name: overrides.collections?.[id]?.trim() || name, kind, modes })),
    },
  }
  families = foldHueFamilies(project, summary.roles, themes, { kinds: kindAnswers, keepRoles: overrides.keepRoles ?? [] })

  // Where the project goes back in Figma: the collections and modes it came
  // from, each holding what it held (PLAN.md §6).
  const nameOf = (/** @type {Collection} */ c) => overrides.collections?.[c.id]?.trim() || c.name || c.id
  const modeName = (/** @type {TokenFile|null} */ file) => file?.mode ?? 'Value'
  const home = new Map(sources.map(([c, path]) => [path, c.id]))
  /** The roles a collection held, and the rules made of them. @param {Collection} c */
  const owned = c => {
    const rules = families.filter(family => family.folded && home.get(family.templates[0].replaceAll(HUE, family.hues[0])) === c.id).map(family => family.id)
    return { roles: Object.keys(project.roles).filter(path => home.get(path) === c.id), ...(rules.length ? { rules } : {}) }
  }
  /** @type {import('../project.mjs').FigmaCollection[]} */
  const layout = []
  for (const c of paletteCollections) {
    /** @type {Record<string, string>} */
    let modes
    if (!themed || c.files.length === 1 && !unit.includes(c)) modes = { [SHARED]: modeName(c.files[0]) }
    else if (unit.includes(c)) modes = Object.fromEntries(themes.filter(theme => c.files.includes(/** @type {TokenFile} */ (themePalette.get(theme.id)))).map(theme => [theme.id, modeName(themePalette.get(theme.id) ?? null)]))
    else modes = Object.fromEntries(themes.map(theme => [theme.id, modeName(fileFor(c, theme))]))
    const holdsRoles = rolesInPalettes.some(([owner]) => owner === c)
    // Groups are listed only when palette collections hold different colours.
    const several = paletteCollections.some(other => !unit.includes(other))
    layout.push({ name: nameOf(c), holds: holdsRoles ? 'both' : 'palette', modes, ...(several ? { groups: groupsBy.get(c.id) ?? [] } : {}), ...(holdsRoles ? owned(c) : {}) })
  }
  for (const c of roleCollections.filter(c => c.kind === 'roles')) {
    const modes = c.files.length === 1 ? { [SHARED]: modeName(c.files[0]) } : Object.fromEntries(themes.map(theme => [theme.id, modeName(fileFor(c, theme))]))
    layout.push({ name: nameOf(c), holds: 'roles', modes, ...owned(c) })
  }
  // One palette and one role collection need no lists: they hold everything.
  if (layout.filter(c => c.holds !== 'palette').length === 1) for (const c of layout) if (c.holds !== 'palette') { delete c.roles; delete c.rules }
  project.figma = { collections: layout }

  const checked = validateProject(project)
  errors.push(...checked.errors)
  warnings.push(...checked.warnings)
  for (const c of /** @type {{id:string, name:string|null, kind:string}[]} */ (project.source?.collections ?? []).filter(c => c.kind !== 'other' && !c.name)) {
    questions.push({ type: 'collection-name', collection: c.id, message: `The export does not name the collection read as ${c.id}: Figma names its files after modes.` })
  }
  const unknown = Object.entries(project.roles).filter(([, role]) => !role.kind).map(([path]) => path)
  const lines = hueFamilies(project).flatMap(rule => Object.keys(rule.lines).filter(template => !rule.kinds?.[template]))
  if (unknown.length || lines.length) {
    const count = unknown.length + lines.length
    questions.push({ type: 'kind', roles: unknown, lines, message: `${count} role(s) or rule line(s) have no preview kind: neither their scopes nor their names tell it.` })
  }
  return done(project)
}

/** Roles repeated for every hue with one step per theme become a hue-family
 * rule, and stop being stored, when the rule gives each of them back exactly:
 * no description, no opacity, one preview kind (kept by the line, or the one
 * the review gave the line), every binding a palette colour of its own hue
 * (or one fixed colour). Lines covering the same hues are one rule. A family
 * the review keeps as roles is listed but not folded.
 * @param {Project} project @param {ReturnType<typeof analyse>['summary']['roles']} sets @param {{id:string, name:string}[]} themes
 * @param {{kinds:Record<string,RoleKind>, keepRoles:string[]}} answers @returns {Family[]} */
function foldHueFamilies(project, sets, themes, answers) {
  const ramps = new Set(project.palette.groups.filter(group => group.kind === 'ramp' && !group.alpha).map(group => group.id))
  /** @typedef {{hues:string[], lines:Record<string,Record<string,string>>, kinds:Record<string,import('../project.mjs').RoleKind>, paths:string[]}} Folded */
  /** @type {Map<string, Folded>} */
  const rules = new Map()
  for (const family of sets.flatMap(set => set.perHue.filter(item => item.consistent))) {
    const hues = [...family.hues].sort()
    if (!hues.every(hue => ramps.has(hue))) continue
    const paths = hues.map(hue => family.template.replaceAll(HUE, hue))
    const members = paths.map(path => project.roles[path])
    if (members.some(role => !role || role.description || role.opacity)) continue
    const answered = Object.hasOwn(answers.kinds, family.template)
    if (!answered && new Set(members.map(role => role.kind ?? null)).size > 1) continue
    /** @type {Record<string,string>} */
    const line = {}
    for (const theme of themes) {
      const targets = members.map(role => {
        const binding = role.bindings[theme.id] ?? role.bindings[SHARED]
        return binding && 'palette' in binding ? binding.palette : null
      })
      const steps = new Set(targets.map((path, i) => path && parentOf(path) === hues[i] ? path.slice(hues[i].length + 1) : null))
      if (steps.size === 1 && !steps.has(null)) line[theme.id] = `${HUE}/${[...steps][0]}`
      else if (new Set(targets).size === 1 && targets[0]) line[theme.id] = targets[0]
      else break
    }
    if (Object.keys(line).length !== themes.length) continue
    const targets = Object.values(line)
    const key = hues.join(',')
    if (!rules.has(key)) rules.set(key, { hues, lines: {}, kinds: {}, paths: [] })
    const rule = /** @type {Folded} */ (rules.get(key))
    rule.lines[family.template] = themes.length > 1 && targets.every(t => t === targets[0]) ? { [SHARED]: targets[0] } : line
    const kind = answered ? answers.kinds[family.template] : members[0].kind
    if (kind) rule.kinds[family.template] = kind
    rule.paths.push(...paths)
  }
  const used = new Set()
  /** @type {Family[]} */
  const families = []
  for (const rule of rules.values()) {
    const templates = Object.keys(rule.lines)
    const segments = templates[0].split('/')
    const base = slug(segments[segments.indexOf(HUE) - 1] ?? '') || 'family'
    let id = base
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`
    used.add(id)
    const folded = !templates.some(template => answers.keepRoles.includes(template))
    families.push({ id, templates, hues: rule.hues, folded })
    if (!folded) {
      // Kept as roles: a kind the review gave the line reaches each of them
      // that was not given one of its own.
      for (const template of templates) if (Object.hasOwn(answers.kinds, template)) {
        for (const hue of rule.hues) {
          const path = template.replaceAll(HUE, hue)
          if (project.roles[path] && !Object.hasOwn(answers.kinds, path)) project.roles[path].kind = answers.kinds[template]
        }
      }
      continue
    }
    project.rules.push({ id, type: 'hue-family', exclude: [...ramps].filter(hue => !rule.hues.includes(hue)), lines: rule.lines,
      ...(Object.keys(rule.kinds).length ? { kinds: rule.kinds } : {}) })
    for (const path of rule.paths) delete project.roles[path]
  }
  return families
}

/** The result of an import that could not be recognised at all: the review
 * shows the problem in place of what was recognised.
 * @param {string[]} names @param {string[]} errors @returns {ImportResult} */
export function failedImport(names, errors) {
  return { project: null, errors, warnings: [], questions: [], summary: { files: names.length, collections: [], palettes: [], roles: [], issues: [] },
    files: names.map(name => ({ name, mode: null, collection: null })), themes: [], families: [] }
}

/** Whether parsed JSON is a token document: some object in it has a `$value`. @param {unknown} data */
export function isTokenDocument(data) {
  const seen = (/** @type {unknown} */ node, depth = 0) => depth < 32 && node !== null && typeof node === 'object' && !Array.isArray(node) &&
    ('$value' in node || Object.values(node).some(child => seen(child, depth + 1)))
  return seen(data)
}

/** What an import made, or why it made nothing, in a sentence or two. @param {ImportResult} result */
export function describeImport(result) {
  const count = (/** @type {number} */ n, /** @type {string} */ word) => `${n} ${word}${n === 1 ? '' : 's'}`
  if (!result.project) {
    const shown = result.errors.slice(0, 3).join(' ')
    return `Nothing was imported. ${shown}${result.errors.length > 3 ? ` And ${count(result.errors.length - 3, 'more problem')}.` : ''}`
  }
  const { project } = result
  const made = [count(project.themes.length, 'theme'), count(Object.keys(project.palette.colors).length, 'colour'),
    count(Object.keys(project.roles).length, 'role'), ...(project.rules.length ? [count(project.rules.length, 'hue-family rule')] : [])]
  const open = result.questions.map(question => question.message)
  return `New project “${project.name}”: ${made.join(', ')}.${open.length ? ` Still to settle: ${open.join(' ')}` : ''}${result.warnings.length ? ` ${count(result.warnings.length, 'warning')}: ${result.warnings[0]}${result.warnings.length > 1 ? ' …' : ''}` : ''}`
}
