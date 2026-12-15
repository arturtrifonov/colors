import { mount } from 'svelte'
import { registerIcons } from '@stylos/ui'
import darkMode from '@stylos/ui/icons/dark_mode'
import download from '@stylos/ui/icons/download'
import folderOpen from '@stylos/ui/icons/folder_open'
import history from '@stylos/ui/icons/history'
import lightMode from '@stylos/ui/icons/light_mode'
import login from '@stylos/ui/icons/login'
import logout from '@stylos/ui/icons/logout'
import redo from '@stylos/ui/icons/redo'
import undo from '@stylos/ui/icons/undo'
import upload from '@stylos/ui/icons/upload'
import '@stylos/ui/tokens.css'
import '@stylos/ui/fonts.css'
import '@stylos/ui/text.css'
import './styles.css'
import App from './App.svelte'
import type { Snapshot } from './model.mjs'
import { OPEN_STORAGE, STYLOS_ID } from './source.mjs'
import { migrateSingleProject, openBrowserStore } from './storage.mjs'
import type { ProjectRecord } from './storage.mjs'

registerIcons(darkMode, download, folderOpen, history, lightMode, login, logout, redo, undo, upload)

const root = document.getElementById('root')!

function loadError(message: string) {
  const main = document.createElement('main')
  main.className = 'load-error'
  for (const [tag, text] of [['h1', 'Colors could not be loaded'], ['p', message], ['p', 'Run npm run dev from the Colors repository.']]) {
    const element = document.createElement(tag)
    element.textContent = text
    main.append(element)
  }
  root.replaceChildren(main)
}

fetch('./stylos.json')
  .then(response => {
    if (!response.ok) throw new Error(`Token snapshot could not be loaded (${response.status}).`)
    return response.json() as Promise<Snapshot>
  })
  .then(async snapshot => {
    if (snapshot.schemaVersion !== 1 || !snapshot.palette || !Array.isArray(snapshot.roles)) {
      throw new Error('Unsupported token snapshot. Rebuild the color editor.')
    }
    const store = await openBrowserStore()
    let initialNotice = store.lasting ? '' : 'Browser storage is unavailable: projects are kept only until this page closes.'
    let initialRecord: ProjectRecord | null = null
    try {
      const moved = await migrateSingleProject(store, localStorage)
      if (moved) localStorage.setItem(OPEN_STORAGE, moved.id)
      const open = localStorage.getItem(OPEN_STORAGE)
      if (open && open !== STYLOS_ID) initialRecord = await store.open(open).catch(() => null)
    } catch (error) { initialNotice = `Kept projects could not be read: ${(error as Error).message}` }
    const initialProjects = await store.list().catch(() => [])
    root.replaceChildren()
    mount(App, { target: root, props: { snapshot, store, initialProjects, initialRecord, initialNotice } })
  })
  .catch(error => loadError(String(error.message)))
