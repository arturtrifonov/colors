// Where an editing session's project comes from and how its draft is kept.
// Stylos keeps its `stylos-color-changes` draft and its invariants; any other
// project keeps itself, checked by the general model. Storage beyond the
// browser is step 2 of PLAN.md §4.4.
import { FORMAT, assertValid } from './project.mjs'
import { projectFromSnapshot, projectFromStylosChanges, stylosChangesFromProject, stylosStateFromProject } from './stylos-project.mjs'
import { draftFromFigmaBundle } from './figma-bundle.mjs'
import { validateProjections } from './projection.mjs'

/** @typedef {import('./model.mjs').Snapshot} Snapshot */
/** @typedef {import('./model.mjs').ChangeSet} ChangeSet */
/** @typedef {import('./project.mjs').Project} Project */
/**
 * @typedef {object} Source
 * @property {'stylos'|'project'} kind
 * @property {string} name
 * @property {Project} base
 * @property {string} storageKey
 * @property {string} draftName
 * @property {Snapshot|null} snapshot
 * @property {(project: Project) => void} check Throws where the project cannot be kept as this source's draft.
 * @property {(project: Project) => unknown} serialize
 * @property {(project: Project) => unknown} file What Save draft downloads.
 * @property {(saved: unknown) => Project} restore
 * @property {(data: unknown) => Project|null} open A file in this source's own formats, or null when the file is not one.
 */

export const PROJECT_STORAGE = 'colors.project.v1'

/** A Stylos draft as a project; its LCH points must project to its HEX values.
 * @param {Snapshot} snapshot @param {ChangeSet} input */
function openStylosDraft(snapshot, input) {
  const project = projectFromStylosChanges(snapshot, input)
  const { palette, coordinates } = stylosStateFromProject(snapshot, project)
  validateProjections(palette, coordinates)
  return project
}

/** @param {Snapshot} snapshot @returns {Source} */
export function stylosSource(snapshot) {
  return {
    kind: 'stylos', name: 'Stylos', base: projectFromSnapshot(snapshot), storageKey: 'stylos.colors.draft.v1',
    draftName: 'stylos-colors.draft.json', snapshot,
    check: project => { stylosChangesFromProject(snapshot, project) },
    serialize: project => stylosChangesFromProject(snapshot, project),
    file: project => stylosChangesFromProject(snapshot, project),
    restore: saved => openStylosDraft(snapshot, /** @type {ChangeSet} */ (saved)),
    open: data => {
      const format = /** @type {{format?: string}|null} */ (data)?.format
      if (format === 'stylos-figma-colors') return openStylosDraft(snapshot, draftFromFigmaBundle(snapshot, data))
      if (format === 'stylos-color-changes') return openStylosDraft(snapshot, /** @type {ChangeSet} */ (data))
      return null
    },
  }
}

const slug = (/** @type {string} */ name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'

/** Any Colors project. Its browser draft keeps the opened project beside the
 * current one, so changes survive a reload. */
/** The editor edits a palette: a project with no colour is valid, but not editable here.
 * @param {Project} project */
function editable(project) {
  assertValid(project)
  if (!project.palette.groups.some(group => group.members.length)) throw new Error('A project needs at least one colour to edit.')
  return project
}

/** @param {Project} base @returns {Source} */
export function projectSource(base) {
  editable(base)
  return {
    kind: 'project', name: base.name, base, storageKey: PROJECT_STORAGE, draftName: `${slug(base.name)}.colors.json`, snapshot: null,
    check: project => { editable(project) },
    serialize: project => ({ base, project }),
    file: project => project,
    restore: saved => editable(/** @type {{project: Project}} */ (saved).project),
    open: data => /** @type {{format?: string}|null} */ (data)?.format === FORMAT ? editable(/** @type {Project} */ (data)) : null,
  }
}

/** The project left open in this browser, if any. Throws when one is kept but
 * no longer opens, so the app can close it and say so.
 * @returns {Source|null} */
export function savedProjectSource() {
  let saved = null
  try { saved = /** @type {{base: Project}|null} */ (JSON.parse(localStorage.getItem(PROJECT_STORAGE) ?? 'null')) } catch { return null }
  return saved ? projectSource(saved.base) : null
}
