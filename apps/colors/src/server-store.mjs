// The owner's server as a ProjectStore (storage.mjs): the same methods, over
// the server's project routes (apps/colors-server). Only the signed-in owner
// reaches them; the published address of a project is public.

/** @typedef {import('./storage.mjs').ProjectStore} ProjectStore */
/** @typedef {import('./storage.mjs').ProjectRecord} ProjectRecord */

/**
 * @param {{csrf: string, base?: string, fetch?: typeof fetch}} options
 * @returns {ProjectStore & {publish: NonNullable<ProjectStore['publish']>, address: NonNullable<ProjectStore['address']>}}
 */
export function createServerStore({ csrf, base = '.', fetch: send = (...args) => fetch(...args) }) {
  /** @param {string} route @param {RequestInit & {expected?: string}} [init] */
  async function call(route, { expected, ...init } = {}) {
    const write = init.method && init.method !== 'GET'
    const response = await send(`${base}${route}`, { cache: 'no-store', ...init, headers: {
      ...(write ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf } : {}), ...(expected ? { 'If-Match': expected } : {}),
    } })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw Object.assign(new Error(data.message ?? `The server could not complete this request (HTTP ${response.status}).`), { status: response.status })
    return data
  }
  const project = (/** @type {string} */ id) => `/api/projects/${encodeURIComponent(id)}`
  return {
    kind: 'server', label: 'Server', lasting: true,
    // The Stylos project is the built-in Stylos entry, with its own server workspace.
    list: async () => (await call('/api/projects')).filter((/** @type {{stylos: boolean}} */ item) => !item.stylos),
    open: id => call(project(id)),
    create: async (saved, draft = null) => {
      const record = await call('/api/projects', { method: 'POST', body: JSON.stringify(saved) })
      if (!draft) return record
      await call(`${project(record.id)}/draft`, { method: 'PUT', body: JSON.stringify({ draft }) })
      return { ...record, draft }
    },
    keepDraft: async (id, draft) => { await call(`${project(id)}/draft`, { method: 'PUT', body: JSON.stringify({ draft }) }) },
    save: (id, saved, expected) => call(project(id), { method: 'PUT', body: JSON.stringify(saved), expected }),
    history: id => call(`${project(id)}/history`),
    revision: (id, revision) => call(`${project(id)}/revisions/${encodeURIComponent(revision)}`),
    remove: async (id, expected) => { await call(project(id), { method: 'DELETE', expected }) },
    publish: (id, expected) => call(`${project(id)}/publish`, { method: 'POST', expected }),
    address: id => `${base}/projects/${encodeURIComponent(id)}.json`,
  }
}
