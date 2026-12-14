// One editing session: the project, the one it was opened as, its history and
// what the screen is showing. The project is the state; its source decides how
// a draft is checked and kept — Stylos's draft format for Stylos, the project
// itself for any other (source.ts).
import { colorSpaces } from './huetone/shared/colorFuncs'
import { wcagContrast } from './huetone/shared/color'
import { spaceName } from './huetone/shared/types'
import type { LCH } from './huetone/shared/types'
import { colorCss } from './model.mjs'
import { FORMAT, addRamp, addRole, addStep, allRoles, colorValue, diffProjects, groupById, lastSegment, removeRole, resolveRole, setColor } from './project.mjs'
import type { Binding, Project, RoleKind } from './project.mjs'
import { assignRole, assignRuleLine, dependentRoles, groupOf, removeAddition, revertColor, revertRole, revertRuleLine, setRoleKind } from './session.mjs'
import { stylosChangesFromProject, stylosStateFromProject } from './stylos-project.mjs'
import type { Source } from './source.mjs'
import { coordinateOf, editorColor, interpolatedStep, outsideSrgb } from './editing'
import { createHistory, recordHistory, redoHistory, undoHistory } from './history.mjs'
import { groupRoles } from './role-groups.mjs'
import { isTokenDocument } from './import/build.mjs'

const MAX_FILE = 5 * 1024 * 1024
export type TokenInput = { name: string; document: any }
/** Parsed JSON of chosen files, refused whole when one is too large or not JSON. */
export async function readJsonFiles(files: File[]): Promise<TokenInput[]> {
  const large = files.find(file => file.size > MAX_FILE)
  if (large) throw new Error(`${large.name} is too large (maximum 5 MB).`)
  return Promise.all(files.map(async file => {
    try { return { name: file.name, document: JSON.parse(await file.text()) } }
    catch { throw new Error(`${file.name} is not JSON.`) }
  }))
}

export const HEX = /^#[0-9a-f]{6}$/i
export type View = 'Palette' | 'Semantic' | 'Special' | 'Changes'
export type RoleItem = { path: string; generated: string | null }

function restore(source: Source) {
  try {
    return { project: source.restore(), problem: '', recovery: '' }
  } catch (error) {
    let recovery = ''
    try { recovery = source.stored() } catch { /* nothing readable to offer */ }
    return { project: source.base, problem: `Saved draft: ${(error as Error).message}`, recovery }
  }
}

export function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  setTimeout(() => { link.remove(); URL.revokeObjectURL(url) }, 1000)
}

export class Editor {
  readonly source: Source
  readonly base: Project
  /** Called when a file holds a whole other project: the app opens it as a new session. */
  onProject: (project: Project, notice?: string) => void = () => {}
  /** Token files go to the import review; nothing is made until it creates a project. */
  onImport: (inputs: TokenInput[]) => void = () => {}
  history
  theme = $state('')
  view = $state<View>('Palette')
  space = $state(spaceName.oklch)
  showColors = $state(true)
  grayscalePinned = $state(false)
  grayscaleHeld = $state(false)
  notice = $state('')
  recovery = $state('')
  storageAvailable = $state(true)
  selection = $state('')
  selectedRolePath = $state('')
  private editGroup: string | null = null
  private editSequence = 0

  constructor(source: Source) {
    this.source = source
    this.base = source.base
    this.theme = source.base.themes[0].id
    const initial = restore(source)
    this.history = $state.raw(createHistory(initial.project, this.base))
    this.notice = initial.problem
    this.recovery = initial.recovery
    this.storageAvailable = !initial.problem
    this.selection = this.base.palette.colors['indigo/700'] ? 'indigo/700' : this.base.palette.groups[0].members[0]
    this.selectedRolePath = Object.keys(this.base.roles)[0] ?? ''
  }

  get snapshot() { return this.source.snapshot! }
  get isStylos() { return this.source.kind === 'stylos' }
  project = $derived.by(() => this.history.present as Project)
  themes = $derived(this.project.themes)
  /** Stylos only: the project as Stylos's draft, for its server workspace. */
  patch = $derived.by(() => this.isStylos ? stylosChangesFromProject(this.snapshot, this.project) : null)
  /** Stylos only: the project in Stylos's editing shapes, for the Figma transfer formats. */
  stylosState = $derived.by(() => this.isStylos ? stylosStateFromProject(this.snapshot, this.project) : null)
  changes = $derived.by(() => diffProjects(this.base, this.project))
  /** The app's own chrome follows the edited theme where it reads as dark. */
  chromeTheme = $derived(/dark|night/i.test(`${this.theme} ${this.themes.find(item => item.id === this.theme)?.name ?? ''}`) ? 'dark' : 'light')
  private roleMap = $derived(allRoles(this.project))
  roles = $derived<RoleItem[]>([...this.roleMap].map(([path, role]) => ({ path, generated: role.generated })))
  hues = $derived(this.project.palette.groups.map(group => group.id))
  coordinateCount = $derived(Object.values(this.project.palette.colors).reduce((sum, color) => sum + Object.keys(color.coordinates ?? {}).length, 0))
  /** Edited values: a colour and its coordinate in one theme count once; group
   * structure is implied by the colours added or removed. */
  editedCount = $derived.by(() => {
    const keys = new Set<string>()
    for (const change of this.changes) {
      if (change.type === 'color' || change.type === 'coordinate') keys.add(`color:${change.key}:${change.path}`)
      else if (change.type === 'role') keys.add(`role:${change.path}:${change.theme}`)
      else if (change.type === 'rule') keys.add(`rule:${change.rule}:${change.template}:${change.theme}`)
      else if (change.type === 'property' && !(change.of === 'group' && change.property === 'members')) keys.add(`property:${change.of}:${change.id}:${change.property}`)
    }
    return keys.size
  })
  outside = $derived(Object.keys(this.project.palette.colors).filter(path => outsideSrgb(this.project, path, this.theme)))
  selected = $derived(this.project.palette.colors[this.selection] ? this.selection : this.project.palette.groups[0].members[0])
  hue = $derived(groupOf(this.project, this.selected)?.id ?? '')
  ramp = $derived(groupById(this.project, this.hue)?.members ?? [])
  colors = $derived(this.ramp.map(path => editorColor(this.project, path, this.theme, this.space)))
  grayscale = $derived(this.grayscalePinned || this.grayscaleHeld)
  private grayPalette = $derived(this.grayscale ? Object.fromEntries(Object.keys(this.project.palette.colors).map(path => [path,
    colorSpaces[this.space].lch2color([editorColor(this.project, path, this.theme, this.space).l, 0, 0]).hex,
  ])) : null)

  // Reads. Paths are palette paths, without a `palette/` prefix.
  colorOf = (path: string, theme: string = this.theme) => colorValue(this.project, path, theme)!
  baseColorOf = (path: string, theme: string = this.theme) => colorValue(this.base, path, theme)
  coordinateOf = (path: string, theme: string = this.theme) => coordinateOf(this.project, path, theme)
  colorChanged = (path: string, theme: string = this.theme) => this.colorOf(path, theme) !== this.baseColorOf(path, theme) ||
    JSON.stringify(this.coordinateOf(path, theme)) !== JSON.stringify(coordinateOf(this.base, path, theme))
  /** The id of a colour's group, or null; `''` is a valid id. */
  groupOf = (path: string): string | null => groupOf(this.project, path)?.id ?? null
  membersOf = (group: string) => groupById(this.project, group)?.members ?? []
  isNewGroup = (group: string) => !groupById(this.base, group)
  resolve = (path: string, theme: string = this.theme) => resolveRole(this.project, path, theme, this.roleMap)
  resolveBase = (path: string, theme: string = this.theme) => {
    try { return resolveRole(this.base, path, theme) } catch { return null }
  }
  /** A role's own binding in a theme, before following it. */
  bindingOf = (path: string, theme: string = this.theme): Binding | null => {
    const bindings = this.roleMap.get(path)?.bindings
    return bindings?.[theme] ?? bindings?.['*'] ?? null
  }
  kindOf = (path: string) => this.roleMap.get(path)?.kind ?? null
  hasRole = (path: string) => this.roleMap.has(path)
  /** Roles a preview can stand on: those shown as a background, else the
   * project's buttons (surfaces). */
  grounds = $derived.by(() => {
    const backgrounds = this.roles.filter(role => this.roleMap.get(role.path)?.kind === 'background')
    return backgrounds.length ? backgrounds : this.roles.filter(role => this.roleMap.get(role.path)?.kind === 'surface' && !role.generated)
  })

  /** The roles previews draw samples with; Stylos names first, then by kind:
   * the first surface and text role, and as the inverted ink the text role
   * that differs most from the first in lightness. */
  samples = $derived.by(() => {
    const ofKind = (kind: string) => [...this.roleMap].filter(([, role]) => role.kind === kind && !role.generated).map(([path]) => path)
    const pick = (names: string[], kind: string) => names.find(name => this.roleMap.has(name)) ?? ofKind(kind)[0] ?? null
    const ink = pick(['text/base'], 'text')
    const light = (path: string) => colorSpaces[this.space].hex2color(this.resolve(path).hex)?.l ?? 0
    const far = ink && !this.roleMap.has('text/inverted') ? [...ofKind('text')]
      .sort((a, b) => Math.abs(light(b) - light(ink)) - Math.abs(light(a) - light(ink)))[0] ?? null : null
    return {
      fill: pick(['surface/subtle/base/default'], 'surface'),
      ink,
      inverted: this.roleMap.has('text/inverted') ? 'text/inverted' : far,
      disabled: pick(['text/disabled'], 'text'),
    }
  })
  /** The ink a surface preview writes with: the disabled ink on a disabled
   * state, otherwise whichever of the ink and the inverted ink reads better. */
  inkOn = (path: string, theme: string = this.theme) => {
    const { ink, inverted, disabled } = this.samples
    if (path.endsWith('/disabled') && disabled) return disabled
    if (!ink || !inverted) return ink
    const surface = this.resolve(path, theme).hex
    return wcagContrast(this.resolve(inverted, theme).hex, surface) > wcagContrast(this.resolve(ink, theme).hex, surface) ? inverted : ink
  }
  dependents = (path: string, theme: string = this.theme) => dependentRoles(this.project, path, theme)
  roleEdited = (path: string) => this.changes.some(change => change.type === 'role' && change.path === path || change.type === 'property' && change.of === 'role' && change.id === path)
  groupedRoles = (special: boolean, filter: string) => groupRoles(this.roles, special, filter)

  /** The project's hue-family rules, shown in the Families view; Stylos has
   * one, its special scale. */
  rules = $derived(this.project.rules.filter(rule => rule.type === 'hue-family'))
  scale = $derived(this.rules[0] ?? null)
  private ruleById = (id: string) => this.project.rules.find(rule => rule.id === id)!
  scaleTarget = (ruleId: string, template: string, theme: string): string => {
    const lines = this.ruleById(ruleId).lines[template]
    return lines[theme] ?? lines['*']
  }
  scaleEdited = (ruleId: string, template: string) => this.changes.some(change => change.type === 'rule' && change.rule === ruleId && change.template === template)

  /** Grayscale changes only what is shown, never a token value. */
  previewColor = (value: string, path?: string | null) => {
    if (!this.grayscale) return value
    if (path && this.grayPalette?.[path]) return this.grayPalette[path]
    const color = HEX.test(value) ? colorSpaces[this.space].hex2color(value) : null
    return color ? colorSpaces[this.space].lch2color([color.l, 0, 0]).hex : value
  }
  /** A role as CSS; an absent role falls back to the given value. */
  roleCss = (path: string | null, theme: string = this.theme, fallback = 'transparent') => {
    if (!path || !this.roleMap.has(path)) return fallback
    const color = this.resolve(path, theme)
    return colorCss({ value: this.previewColor(color.hex, color.palette), alpha: color.alpha })
  }

  beginEdit = () => { this.editGroup ??= `edit-${++this.editSequence}` }
  endEdit = () => { this.editGroup = null }
  /** Every state is checked as its source's draft before it enters history. */
  private commit(next: Project, merge = false) {
    try {
      this.source.check(next)
      this.history = recordHistory(this.history, next, merge ? this.editGroup : null)
      return true
    } catch (error) { this.notice = (error as Error).message; return false }
  }
  private attempt(build: () => Project, merge = false) {
    try { return this.commit(build(), merge) } catch (error) { this.notice = (error as Error).message; return false }
  }
  undo = () => { this.endEdit(); this.history = undoHistory(this.history); this.notice = '' }
  redo = () => { this.endEdit(); this.history = redoHistory(this.history); this.notice = '' }

  edit = (path: string, theme: string, value: string, merge = true) => {
    this.attempt(() => setColor(this.project, path, theme, value), merge)
  }
  editLch = (index: number, lch: LCH) => {
    const path = this.ramp[index]
    this.selection = path
    this.attempt(() => setColor(this.project, path, this.theme, colorSpaces[this.space].lch2color(lch).hex, { space: this.space, lch }), true)
  }
  makeDisplayable = () => {
    const count = this.outside.length
    let next = this.project
    for (const path of this.outside) next = setColor(next, path, this.theme, colorValue(next, path, this.theme)!)
    this.commit(next)
    this.notice = `Made ${count} color${count === 1 ? '' : 's'} displayable in ${this.themeName(this.theme)}.`
  }
  applyChannel = (channel: 'h' | 'l') => {
    const { space, theme, project, selected } = this
    const selectedColor = editorColor(project, selected, theme, space)
    const step = lastSegment(selected)
    const targets = channel === 'h' ? this.ramp
      : project.palette.groups.filter(group => group.kind === 'ramp').flatMap(group => group.members).filter(path => lastSegment(path) === step)
    let next = project
    for (const path of targets) {
      const color = editorColor(project, path, theme, space)
      const lch: LCH = [channel === 'l' ? selectedColor.l : color.l, color.c, channel === 'h' ? selectedColor.h : color.h]
      next = setColor(next, path, theme, colorSpaces[space].lch2color(lch).hex, { space, lch })
    }
    this.commit(next)
  }
  /** A ramp to copy from: the selected one, or the first if a loose group is selected. */
  private sourceRamp() {
    const selected = groupById(this.project, this.hue)
    return selected?.kind === 'ramp' ? selected.id : this.project.palette.groups.find(group => group.kind === 'ramp')!.id
  }
  addRow = (name: string) => {
    const from = this.sourceRamp()
    if (this.attempt(() => addRamp(this.project, name, from))) this.selection = this.membersOf(name)[0]
  }
  addColumn = (step: string) => {
    const { project, space } = this
    const hue = this.sourceRamp()
    if (this.attempt(() => addStep(project, step, (group, key) => interpolatedStep(project, group, step, key, space)))) this.selection = `${hue}/${step}`
  }
  removeAddition = (path: string) => {
    const group = groupOf(this.project, path)!.id
    try {
      const { project } = removeAddition(this.project, this.base, path)
      if (this.commit(project)) this.selection = groupById(project, group)?.members[0] ?? project.palette.groups[0].members[0]
    } catch (error) { this.notice = (error as Error).message }
  }
  revert = (path: string, theme: string) => {
    if (!this.base.palette.colors[path]) return this.removeAddition(path)
    this.attempt(() => revertColor(this.project, this.base, path, theme))
  }

  assignRole = (path: string, theme: string, target: string) => {
    const binding: Binding = { palette: target }
    this.attempt(() => assignRole(this.project, this.base, path, theme, binding))
  }
  /** Bind a role to a palette colour, another role or its own value. */
  bindRoleTo = (path: string, theme: string, binding: Binding) => {
    this.attempt(() => assignRole(this.project, this.base, path, theme, binding))
  }
  setKind = (path: string, kind: RoleKind | null) => { this.attempt(() => setRoleKind(this.project, path, kind)) }
  /** A new role, bound in every theme to the first palette colour; the
   * inspector binds it from there. Returns whether it was added. */
  addRole = (path: string, kind: RoleKind | null) => {
    const first = this.project.palette.groups.find(group => group.members.length)!.members[0]
    const added = this.attempt(() => addRole(this.project, path.trim(), { palette: first }, kind))
    if (added) this.selectedRolePath = path.trim()
    return added
  }
  removeRole = (path: string) => {
    if (this.attempt(() => removeRole(this.project, path)) && this.selectedRolePath === path) this.selectedRolePath = ''
  }

  /** A saved revision the Changes view compares the draft with, in place of
   * the opened one; nothing is edited while it is shown. */
  reference = $state.raw<{ project: Project; label: string } | null>(null)
  comparison = $derived(this.reference ? diffProjects(this.reference.project, this.project) : null)
  /** A revision becomes the draft, as one edit: Undo brings the draft back,
   * and Save records it as a new revision. History is not rewritten. */
  restore = (project: Project, label: string) => {
    if (this.commit(structuredClone(project))) {
      this.reference = null
      this.notice = `${label.charAt(0).toUpperCase()}${label.slice(1)} is now the draft. Save keeps it as a new revision; Undo brings the previous draft back.`
    }
  }
  descriptionOf = (path: string) => this.project.roles[path]?.description ?? null
  revertRole = (path: string, theme?: string) => { this.attempt(() => revertRole(this.project, this.base, path, theme)) }
  assignScale = (ruleId: string, template: string, theme: string, target: string) => {
    this.attempt(() => assignRuleLine(this.project, this.base, ruleId, template, theme, target))
  }
  revertScale = (ruleId: string, template: string, theme?: string) => { this.attempt(() => revertRuleLine(this.project, this.base, ruleId, template, theme)) }

  reset = () => {
    if (this.recovery && !window.confirm('Discard the saved draft that could not be restored? Download it first if you need it.')) return
    this.endEdit()
    this.commit(this.base)
    this.recovery = ''
    this.notice = 'All changes reset in every theme. Undo restores the draft.'
    this.storageAvailable = true
  }
  private replace(project: Project) {
    if (this.recovery && !window.confirm('Replace the saved draft that could not be restored?')) return false
    this.endEdit()
    this.commit(project)
    this.recovery = ''
    this.storageAvailable = true
    return true
  }
  /** A draft or transfer in this source's formats; throws on anything else. */
  openData = (data: unknown) => {
    const project = this.source.open(data)
    if (!project) throw new Error(this.isStylos ? 'This is not a supported Stylos color changes file.' : 'This is not a draft of this project.')
    return this.replace(project)
  }
  openDraft = (input: unknown) => this.openData(input)
  openBundle = (input: unknown) => this.openData(input)
  /** One project file or draft opens as before. Token documents — a Figma
   * variable export, one file per collection and mode, or plain DTCG — go to
   * the import review together. */
  loadFiles = async (files: File[]) => {
    if (!files.length) return
    try {
      const inputs = await readJsonFiles(files)
      if (inputs.length === 1) {
        const [{ document: data }] = inputs
        if (data?.format === FORMAT) { this.onProject(data); return }
        const draft = this.source.open(data)
        if (draft) { if (this.replace(draft)) this.notice = 'Draft opened. Undo restores the previous draft.'; return }
        if (!isTokenDocument(data)) this.openData(data)
      }
      const odd = inputs.find(input => !isTokenDocument(input.document))
      if (odd) throw new Error(`${odd.name} holds no tokens. Open a project or draft on its own; token files can be opened together.`)
      this.onImport(inputs)
    } catch (error) { this.notice = (error as Error).message }
  }
  themeName = (id: string) => this.themes.find(theme => theme.id === id)?.name ?? id
  draftFile = () => ({ name: this.source.draftName, content: JSON.stringify(this.source.file(this.project), null, 2) + '\n' })
  /** Never replace an unreadable or stale saved draft on startup. */
  persist() {
    if (!this.storageAvailable) return
    const lost = () => {
      this.storageAvailable = false
      this.notice = 'Browser storage is unavailable. Download the draft to keep your changes.'
    }
    try {
      // Stylos counts what its draft can show; a project keeps any difference from its revision.
      const kept = this.source.keep(this.project, this.isStylos ? this.editedCount > 0 : this.changes.length > 0)
      if (kept) kept.catch(lost)
    } catch { lost() }
  }
  openStep = (path: string) => {
    this.selection = path
    this.view = 'Palette'
  }
}
