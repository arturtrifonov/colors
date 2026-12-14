// Where an editing session's project comes from and how its draft is kept.
// Stylos keeps its `stylos-color-changes` draft in this browser's storage and
// its invariants; any other project is a record of a ProjectStore
// (storage.mjs), its draft kept beside its last saved revision.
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
 * @property {Project} base What changes are counted against: Stylos's tokens, or a project's last saved revision.
 * @property {string} draftName
 * @property {Snapshot|null} snapshot
 * @property {import('./storage.mjs').ProjectRecord|null} record The kept project, for any project but Stylos.
 * @property {import('./storage.mjs').ProjectStore|null} store Where it is kept.
 * @property {(project: Project) => void} check Throws where the project cannot be kept as this source's draft.
 * @property {(project: Project) => unknown} file What the draft download holds.
 * @property {() => Project} restore The kept draft, or the base when there is none; throws when the kept draft no longer opens.
 * @property {() => string} stored The kept draft as text, to download when it no longer opens.
 * @property {(project: Project, edited: boolean) => void|Promise<void>} keep Keep the current draft; an unedited one is dropped.
 * @property {(data: unknown) => Project|null} open A file in this source's own formats, or null when the file is not one.
 */

export const STYLOS_STORAGE = 'stylos.colors.draft.v1'
/** Stylos's place in the list of projects, and in `OPEN_STORAGE`. */
export const STYLOS_ID = 'stylos'
/** Which project was open last in this browser: Stylos, a browser project's id, or `server:` and a server project's id. */
export const OPEN_STORAGE = 'colors.open.v1'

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
    kind: 'stylos', name: 'Stylos', base: projectFromSnapshot(snapshot), record: null, store: null,
    draftName: 'stylos-colors.draft.json', snapshot,
    check: project => { stylosChangesFromProject(snapshot, project) },
    file: project => stylosChangesFromProject(snapshot, project),
    restore() {
      const saved = localStorage.getItem(STYLOS_STORAGE)
      return saved ? openStylosDraft(snapshot, JSON.parse(saved)) : this.base
    },
    stored: () => localStorage.getItem(STYLOS_STORAGE) ?? '',
    keep: (project, edited) => {
      if (edited) localStorage.setItem(STYLOS_STORAGE, JSON.stringify(stylosChangesFromProject(snapshot, project)))
      else localStorage.removeItem(STYLOS_STORAGE)
    },
    open: data => {
      const format = /** @type {{format?: string}|null} */ (data)?.format
      if (format === 'stylos-figma-colors') return openStylosDraft(snapshot, draftFromFigmaBundle(snapshot, data))
      if (format === 'stylos-color-changes') return openStylosDraft(snapshot, /** @type {ChangeSet} */ (data))
      return null
    },
  }
}

const slug = (/** @type {string} */ name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'

/** The editor edits a palette: a project with no colour is valid, but not editable here.
 * @param {Project} project */
export function editable(project) {
  assertValid(project)
  if (!project.palette.groups.some(group => group.members.length)) throw new Error('A project needs at least one colour to edit.')
  return project
}

/** A kept project. Its draft is written on every edit, one write at a time and
 * the latest last; `settled` resolves once the last one is written.
 * @param {import('./storage.mjs').ProjectRecord} record @param {import('./storage.mjs').ProjectStore} store
 * @returns {Source & {settled: () => Promise<void>}} */
export function projectSource(record, store) {
  editable(record.saved)
  const NONE = Symbol('none')
  /** @type {Project|null|typeof NONE} */
  let pending = NONE
  /** @type {Promise<void>|null} */
  let writing = null
  async function flush() {
    try {
      while (pending !== NONE) {
        const next = pending
        pending = NONE
        await store.keepDraft(record.id, next)
      }
    } finally { writing = null }
  }
  return {
    kind: 'project', name: record.name, base: record.saved, record, store, draftName: `${slug(record.name)}.colors.json`, snapshot: null,
    check: project => { editable(project) },
    file: project => project,
    restore: () => record.draft ? editable(record.draft) : record.saved,
    stored: () => record.draft ? JSON.stringify(record.draft, null, 2) : '',
    keep(project, edited) {
      pending = edited ? project : null
      writing ??= flush()
      return writing
    },
    settled: async () => { while (writing) await writing },
    open: data => /** @type {{format?: string}|null} */ (data)?.format === FORMAT ? editable(/** @type {Project} */ (data)) : null,
  }
}
