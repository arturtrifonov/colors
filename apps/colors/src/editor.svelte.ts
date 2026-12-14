// One editing session: the project, the one it was opened as, its history and
// what the screen is showing. The project is the state; Stylos's draft format
// is read and written through stylos-project.mjs at the edges (storage, files,
// the server and Figma) until step 2 of PLAN.md §4.4.
import { colorSpaces } from './huetone/shared/colorFuncs'
import { spaceName } from './huetone/shared/types'
import type { LCH } from './huetone/shared/types'
import { colorCss } from './model.mjs'
import type { ChangeSet, Snapshot, Theme } from './model.mjs'
import { addRamp, addStep, allRoles, colorValue, groupById, lastSegment, resolveRole, setColor } from './project.mjs'
import type { Binding, Project } from './project.mjs'
import { assignRole, assignRuleLine, dependentRoles, groupOf, removeAddition, revertColor, revertRole, revertRuleLine } from './session.mjs'
import { SPECIAL, projectFromSnapshot, projectFromStylosChanges, stylosChangesFromProject, stylosStateFromProject } from './stylos-project.mjs'
import { coordinateOf, editorColor, interpolatedStep, outsideSrgb, validateProjections } from './editing'
import { draftFromFigmaBundle } from './figma-bundle.mjs'
import { createHistory, recordHistory, redoHistory, undoHistory } from './history.mjs'
import { groupRoles } from './role-groups.mjs'

const STORAGE = 'stylos.colors.draft.v1'
export const HEX = /^#[0-9a-f]{6}$/i
export type View = 'Palette' | 'Semantic' | 'Special' | 'Changes'
export type RoleItem = { path: string; generated: string | null }

/** A Stylos draft as a project; its LCH points must project to its HEX values. */
function opened(snapshot: Snapshot, input: ChangeSet): Project {
  const project = projectFromStylosChanges(snapshot, input)
  const { palette, coordinates } = stylosStateFromProject(snapshot, project)
  validateProjections(palette, coordinates)
  return project
}

function restore(snapshot: Snapshot, base: Project) {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(STORAGE)
    const project = saved ? opened(snapshot, JSON.parse(saved) as ChangeSet) : base
    return { project, problem: '', recovery: '' }
  } catch (error) {
    return { project: base, problem: `Saved draft: ${(error as Error).message}`, recovery: saved ?? '' }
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
  readonly snapshot: Snapshot
  readonly base: Project
  history
  theme = $state<Theme>('light')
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

  constructor(snapshot: Snapshot) {
    this.snapshot = snapshot
    this.base = projectFromSnapshot(snapshot)
    const initial = restore(snapshot, this.base)
    this.history = $state.raw(createHistory(initial.project, this.base))
    this.notice = initial.problem
    this.recovery = initial.recovery
    this.storageAvailable = !initial.problem
    this.selection = this.base.palette.colors['indigo/700'] ? 'indigo/700' : this.base.palette.groups[0].members[0]
    this.selectedRolePath = Object.keys(this.base.roles)[0] ?? ''
  }

  project = $derived.by(() => this.history.present as Project)
  /** The project as Stylos's draft: what storage, the server and the changes view read. */
  patch = $derived.by(() => stylosChangesFromProject(this.snapshot, this.project))
  /** The project in Stylos's editing shapes, for the Figma transfer formats. */
  stylosState = $derived.by(() => stylosStateFromProject(this.snapshot, this.project))
  private roleMap = $derived(allRoles(this.project))
  roles = $derived<RoleItem[]>([...this.roleMap].map(([path, role]) => ({ path, generated: role.generated })))
  hues = $derived(this.project.palette.groups.map(group => group.id))
  coordinateCount = $derived(Object.values(this.project.palette.colors).reduce((sum, color) => sum + Object.keys(color.coordinates ?? {}).length, 0))
  editedCount = $derived(new Set([...this.patch.changes.map(change => `${change.mode}:${change.path.slice('palette/'.length)}`), ...Object.keys(this.patch.coordinates ?? {})]).size +
    (this.patch.roles?.length ?? 0) + (this.patch.scale?.length ?? 0))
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
  groupOf = (path: string) => groupOf(this.project, path)?.id ?? ''
  membersOf = (group: string) => groupById(this.project, group)?.members ?? []
  isNewGroup = (group: string) => !groupById(this.base, group)
  resolve = (path: string, theme: string = this.theme) => resolveRole(this.project, path, theme, this.roleMap)
  resolveBase = (path: string, theme: string = this.theme) => {
    try { return resolveRole(this.base, path, theme) } catch { return null }
  }
  dependents = (path: string, theme: string = this.theme) => dependentRoles(this.project, path, theme)
  roleEdited = (path: string) => Boolean(this.patch.roles?.some(change => change.path === path))
  groupedRoles = (special: boolean, filter: string) => groupRoles(this.roles, special, filter)

  get scale() { return this.project.rules.find(rule => rule.id === SPECIAL)! }
  scaleTarget = (template: string, theme: string): string => this.scale.lines[template][theme] ?? this.scale.lines[template]['*']
  scaleEdited = (template: string) => Boolean(this.patch.scale?.some(change => change.template === template))

  /** Grayscale changes only what is shown, never a token value. */
  previewColor = (value: string, path?: string | null) => {
    if (!this.grayscale) return value
    if (path && this.grayPalette?.[path]) return this.grayPalette[path]
    const color = HEX.test(value) ? colorSpaces[this.space].hex2color(value) : null
    return color ? colorSpaces[this.space].lch2color([color.l, 0, 0]).hex : value
  }
  roleCss = (path: string, theme: string = this.theme) => {
    const color = this.resolve(path, theme)
    return colorCss({ value: this.previewColor(color.hex, color.palette), alpha: color.alpha })
  }

  beginEdit = () => { this.editGroup ??= `edit-${++this.editSequence}` }
  endEdit = () => { this.editGroup = null }
  /** Every state is checked as a Stylos draft before it enters history. */
  private commit(next: Project, merge = false) {
    try {
      stylosChangesFromProject(this.snapshot, next)
      this.history = recordHistory(this.history, next, merge ? this.editGroup : null)
      return true
    } catch (error) { this.notice = (error as Error).message; return false }
  }
  private attempt(build: () => Project, merge = false) {
    try { return this.commit(build(), merge) } catch (error) { this.notice = (error as Error).message; return false }
  }
  undo = () => { this.endEdit(); this.history = undoHistory(this.history); this.notice = '' }
  redo = () => { this.endEdit(); this.history = redoHistory(this.history); this.notice = '' }

  edit = (path: string, theme: Theme, value: string, merge = true) => {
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
    this.notice = `Made ${count} color${count === 1 ? '' : 's'} displayable in ${this.theme} mode.`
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
  revert = (path: string, theme: Theme) => {
    if (!this.base.palette.colors[path]) return this.removeAddition(path)
    this.attempt(() => revertColor(this.project, this.base, path, theme))
  }

  assignRole = (path: string, theme: Theme, target: string) => {
    const binding: Binding = { palette: target }
    this.attempt(() => assignRole(this.project, this.base, path, theme, binding))
  }
  revertRole = (path: string, theme?: Theme) => { this.attempt(() => revertRole(this.project, this.base, path, theme)) }
  assignScale = (template: string, theme: Theme, target: string) => {
    this.attempt(() => assignRuleLine(this.project, this.base, SPECIAL, template, theme, target))
  }
  revertScale = (template: string, theme?: Theme) => { this.attempt(() => revertRuleLine(this.project, this.base, SPECIAL, template, theme)) }

  reset = () => {
    if (this.recovery && !window.confirm('Discard the saved draft that could not be restored? Download it first if you need it.')) return
    this.endEdit()
    this.commit(this.base)
    this.recovery = ''
    this.notice = 'All changes reset in both themes. Undo restores the draft.'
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
  openDraft = (input: ChangeSet) => this.replace(opened(this.snapshot, input))
  openBundle = (input: unknown) => this.replace(opened(this.snapshot, draftFromFigmaBundle(this.snapshot, input)))
  loadFile = async (file?: File) => {
    if (!file) return
    try {
      if (file.size > 1024 * 1024) throw new Error('The changes file is too large (maximum 1 MB).')
      const data = JSON.parse(await file.text())
      const done = data?.format === 'stylos-figma-colors' ? this.openBundle(data) : this.openDraft(data)
      if (done) this.notice = 'Draft opened. Undo restores the previous draft.'
    } catch (error) { this.notice = (error as Error).message }
  }
  /** Never replace an unreadable or stale saved draft on startup. */
  persist() {
    if (!this.storageAvailable) return
    try {
      if (this.editedCount) localStorage.setItem(STORAGE, JSON.stringify(this.patch))
      else localStorage.removeItem(STORAGE)
    } catch {
      this.storageAvailable = false
      this.notice = 'Browser storage is unavailable. Save a draft file to keep your changes.'
    }
  }
  openStep = (path: string) => {
    this.selection = path
    this.view = 'Palette'
  }
}
