// Where projects are kept. The editor reaches projects only through a
// ProjectStore — list, open, keep a draft, save against a revision, history —
// never through a hard-coded place (PLAN.md §4.4, decision 5). This file holds
// the interface and the browser's store; the owner's server is a second store
// with the same methods.
import { assertValid } from './project.mjs'

/** @typedef {import('./project.mjs').Project} Project */
/**
 * @typedef {object} ProjectSummary
 * @property {string} id
 * @property {string} name
 * @property {string} revision The last saved revision.
 * @property {string} updatedAt
 * @property {boolean} drafted Whether unsaved edits are kept beside the revision.
 */
/**
 * @typedef {object} ProjectRecord
 * @property {string} id
 * @property {string} name
 * @property {string} revision
 * @property {string} updatedAt
 * @property {number} sequence Counts the project's revisions, the first being 1.
 * @property {Project} saved The project at its last saved revision.
 * @property {Project|null} draft Unsaved edits, kept on every change; null when there are none.
 * @property {{revision: string, updatedAt: string}|null} [published] The revision at the project's public address, on the server.
 */
/**
 * @typedef {object} RevisionSummary
 * @property {string} revision
 * @property {number} sequence
 * @property {string} updatedAt
 * @property {string} name
 */
/**
 * @typedef {object} ProjectStore
 * @property {'browser'|'server'} kind
 * @property {string} label Where the projects are, in a person's words.
 * @property {boolean} lasting False when the projects end with the page.
 * @property {() => Promise<ProjectSummary[]>} list
 * @property {(id: string) => Promise<ProjectRecord>} open
 * @property {(project: Project, draft?: Project|null) => Promise<ProjectRecord>} create A new project, saved as its first revision.
 * @property {(id: string, draft: Project|null) => Promise<void>} keepDraft
 * @property {(id: string, project: Project, expected: string) => Promise<ProjectRecord>} save A new revision; refused unless `expected` is the current one.
 * @property {(id: string) => Promise<RevisionSummary[]>} history Newest first.
 * @property {(id: string, revision: string) => Promise<Project>} revision
 * @property {(id: string, expected: string) => Promise<void>} remove
 * @property {(id: string, expected: string) => Promise<ProjectRecord>} [publish] The saved revision at the project's public address; the server only.
 * @property {(id: string) => string} [address] The project's public address; the server only.
 */
/**
 * The few operations a store needs from the place it writes to.
 * @typedef {object} KeyValue
 * @property {(table: 'projects'|'revisions', key: string) => Promise<any>} get
 * @property {(table: 'projects'|'revisions', key: string, value: unknown) => Promise<void>} put
 * @property {(table: 'projects'|'revisions', key: string) => Promise<void>} delete
 * @property {(table: 'projects'|'revisions') => Promise<any[]>} all
 * @property {(key: string, change: (current: ProjectRecord|undefined) => Commit) => Promise<ProjectRecord>} commit
 *   Reads a project, decides what to write and writes it in one transaction, so
 *   no other write lands in between. `change` runs synchronously; its throw writes nothing.
 */
/** @typedef {{record: ProjectRecord, revision?: object}} Commit A project and, when it is a new revision, that revision's entry. */

/** How many revisions the browser keeps for each project. */
export const BROWSER_HISTORY = 50

export class StoreConflict extends Error {}

const now = () => new Date().toISOString()
const id = () => crypto.randomUUID()
/** @param {Project} project */
function checked(project) {
  assertValid(project)
  if (!project.name?.trim()) throw new Error('A project needs a name.')
  return structuredClone(project)
}

/** A store over any key-value place: IndexedDB in the browser, a Map in tests.
 * @param {KeyValue} kv @param {{label?: string, lasting?: boolean}} [options] @returns {ProjectStore} */
export function createBrowserStore(kv, { label = 'This browser', lasting = true } = {}) {
  /** @param {string} key @returns {Promise<ProjectRecord>} */
  async function record(key) {
    const found = await kv.get('projects', key)
    if (!found) throw new Error('This project is no longer kept here.')
    return found
  }
  /** Newest first. @param {string} key */
  const revisionsOf = async key => (await kv.all('revisions')).filter(item => item.id === key).sort((a, b) => b.sequence - a.sequence)
  /** A record that is a new revision, with that revision's history entry. @param {ProjectRecord} next @returns {Commit} */
  const revised = next => ({ record: next, revision: { id: next.id, revision: next.revision, sequence: next.sequence, updatedAt: next.updatedAt, name: next.name, project: next.saved } })
  /** History beyond the limit goes; a failure here loses nothing that matters. @param {string} key */
  async function prune(key) {
    for (const item of (await revisionsOf(key)).slice(BROWSER_HISTORY)) await kv.delete('revisions', `${item.id}/${item.revision}`)
  }
  return {
    kind: 'browser', label, lasting,
    async list() {
      return (await kv.all('projects')).map(({ id, name, revision, updatedAt, draft }) => ({ id, name, revision, updatedAt, drafted: Boolean(draft) }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    },
    open: async key => structuredClone(await record(key)),
    async create(project, draft = null) {
      const saved = checked(project)
      /** @type {ProjectRecord} */
      const next = { id: id(), name: saved.name, revision: id(), updatedAt: now(), sequence: 1, saved, draft: draft ? checked(draft) : null }
      return kv.commit(next.id, current => {
        if (current) throw new Error('A project with this identifier is already kept.')
        return revised(next)
      })
    },
    async keepDraft(key, draft) {
      const kept = draft ? structuredClone(draft) : null
      await kv.commit(key, current => {
        if (!current) throw new Error('This project is no longer kept here.')
        return { record: { ...current, draft: kept } }
      })
    },
    async save(key, project, expected) {
      const saved = checked(project)
      const next = await kv.commit(key, current => {
        if (!current) throw new Error('This project is no longer kept here.')
        if (current.revision !== expected) throw new StoreConflict('This project was saved elsewhere since it was opened. Open it again before saving.')
        return revised({ ...current, name: saved.name, revision: id(), updatedAt: now(), sequence: current.sequence + 1, saved, draft: null })
      })
      await prune(key)
      return next
    },
    async history(key) {
      return (await revisionsOf(key)).map(({ revision, sequence, updatedAt, name }) => ({ revision, sequence, updatedAt, name }))
    },
    async revision(key, revision) {
      const found = await kv.get('revisions', `${key}/${revision}`)
      if (!found) throw new Error('This revision is no longer kept.')
      return structuredClone(found.project)
    },
    async remove(key, _expected) {
      for (const item of await revisionsOf(key)) await kv.delete('revisions', `${key}/${item.revision}`)
      await kv.delete('projects', key)
    },
  }
}

/** A place that ends with the page: when IndexedDB is unavailable, and in tests.
 * @returns {KeyValue} */
export function memoryKeyValue() {
  /** @type {Record<string, Map<string, unknown>>} */
  const tables = { projects: new Map(), revisions: new Map() }
  return {
    get: async (table, key) => structuredClone(tables[table].get(key)),
    put: async (table, key, value) => { tables[table].set(key, structuredClone(value)) },
    delete: async (table, key) => { tables[table].delete(key) },
    all: async table => [...tables[table].values()].map(value => structuredClone(value)),
    // Nothing awaits between the read and the writes, so nothing else runs between them.
    commit: async (key, change) => {
      const { record, revision } = change(structuredClone(/** @type {any} */ (tables.projects.get(key))))
      if (revision) tables.revisions.set(`${record.id}/${/** @type {any} */ (revision).revision}`, structuredClone(revision))
      tables.projects.set(key, structuredClone(record))
      return structuredClone(record)
    },
  }
}

/** IndexedDB, one database for Colors.
 * @param {string} [name] @returns {Promise<KeyValue>} */
export function indexedDbKeyValue(name = 'colors') {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      for (const table of ['projects', 'revisions']) if (!request.result.objectStoreNames.contains(table)) request.result.createObjectStore(table)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Colors is open in another tab with an older version.'))
    request.onsuccess = () => {
      const db = request.result
      /** @template T @param {'projects'|'revisions'} table @param {IDBTransactionMode} mode @param {(store: IDBObjectStore) => IDBRequest<T>} work @returns {Promise<T>} */
      const run = (table, mode, work) => new Promise((done, fail) => {
        const transaction = db.transaction(table, mode)
        const result = work(transaction.objectStore(table))
        transaction.oncomplete = () => done(result.result)
        transaction.onerror = () => fail(transaction.error)
        transaction.onabort = () => fail(transaction.error ?? new Error('Browser storage refused the write.'))
      })
      resolve({
        get: (table, key) => run(table, 'readonly', store => store.get(key)),
        put: async (table, key, value) => { await run(table, 'readwrite', store => store.put(value, key)) },
        delete: async (table, key) => { await run(table, 'readwrite', store => store.delete(key)) },
        all: (table) => run(table, 'readonly', store => store.getAll()),
        commit: (key, change) => new Promise((done, fail) => {
          const transaction = db.transaction(['projects', 'revisions'], 'readwrite')
          /** @type {unknown} */
          let refused = null
          /** @type {ProjectRecord|null} */
          let written = null
          const read = transaction.objectStore('projects').get(key)
          read.onsuccess = () => {
            try {
              const { record, revision } = change(read.result)
              if (revision) transaction.objectStore('revisions').put(revision, `${record.id}/${/** @type {any} */ (revision).revision}`)
              transaction.objectStore('projects').put(record, key)
              written = record
            } catch (error) { refused = error; transaction.abort() }
          }
          transaction.oncomplete = () => done(structuredClone(/** @type {ProjectRecord} */ (written)))
          transaction.onabort = () => fail(refused ?? transaction.error ?? new Error('Browser storage refused the write.'))
        }),
      })
    }
  })
}

/** The browser's store: IndexedDB, or memory with a warning when it is unavailable.
 * @returns {Promise<ProjectStore>} */
export async function openBrowserStore() {
  try { return createBrowserStore(await indexedDbKeyValue()) }
  catch { return createBrowserStore(memoryKeyValue(), { label: 'This page only', lasting: false }) }
}

const SINGLE_PROJECT = 'colors.project.v1'

/** The project left open by the single-project editor of step 1 becomes a kept
 * project, with its unsaved edits as its draft; the old key is then removed.
 * @param {ProjectStore} store @param {Storage} local @returns {Promise<ProjectRecord|null>} */
export async function migrateSingleProject(store, local) {
  const raw = local.getItem(SINGLE_PROJECT)
  // A store that ends with the page would lose it: keep the old key for later.
  if (!raw || !store.lasting) return null
  /** @type {{base: Project, project: Project}} */
  let kept
  try { kept = JSON.parse(raw); checked(kept.base); checked(kept.project) }
  catch { local.removeItem(SINGLE_PROJECT); return null } // unreadable: step 1 dropped it on startup too
  const moved = await store.create(kept.base, JSON.stringify(kept.project) === JSON.stringify(kept.base) ? null : kept.project)
  local.removeItem(SINGLE_PROJECT)
  return moved
}
