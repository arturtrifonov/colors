<script lang="ts">
  import { untrack } from 'svelte'
  import { Button, ButtonIcon, Icon, Link, Switcher, SwitcherItem, TabItem, TabsHorizontal, AlertInline, ToggleLabel } from '@stylos/ui'
  import { Editor, download } from './editor.svelte'
  import type { TokenInput, View } from './editor.svelte'
  import type { Snapshot } from './model.mjs'
  import type { Project } from './project.mjs'
  import { OPEN_STORAGE, STYLOS_ID, projectSource, stylosSource } from './source.mjs'
  import type { Source } from './source.mjs'
  import type { ProjectRecord, ProjectStore, ProjectSummary } from './storage.mjs'
  import { createServerStore } from './server-store.mjs'
  import { Server } from './server.svelte'
  import ChangesView from './ChangesView.svelte'
  import FigmaExport from './FigmaExport.svelte'
  import ProjectExport from './ProjectExport.svelte'
  import ImportReview from './ImportReview.svelte'
  import PaletteView from './PaletteView.svelte'
  import ColorsSignature from './ColorsSignature.svelte'
  import ProjectActions from './ProjectActions.svelte'
  import ProjectBar from './ProjectBar.svelte'
  import ProjectsWindow from './ProjectsWindow.svelte'
  import HistoryWindow from './HistoryWindow.svelte'
  import { emptyProject } from './new-project.mjs'
  import RolesView from './RolesView.svelte'
  import ServerWorkspace from './ServerWorkspace.svelte'

  let { snapshot, store, initialProjects, initialRecord, initialNotice = '' }: {
    snapshot: Snapshot; store: ProjectStore; initialProjects: ProjectSummary[]; initialRecord: ProjectRecord | null; initialNotice?: string
  } = $props()
  const SERVER = 'server:'
  /** A project's place in the project list and in OPEN_STORAGE. */
  const keyOf = (source: Source) => !source.record ? STYLOS_ID : source.store?.kind === 'server' ? SERVER + source.record.id : source.record.id
  // The snapshot and the browser's store are fixed for the page. The project
  // open last in this browser comes back; otherwise Stylos opens. A server
  // project comes back once the owner's session is known.
  function start(source: Source, from?: Editor) {
    const next = new Editor(source)
    next.onProject = (project, notice) => addProject(project, notice ? { notice } : {})
    next.onImport = inputs => { importing = inputs }
    if (from) {
      next.view = from.view === 'Special' && !next.scale ? 'Palette' : from.view
      if (next.themes.some(theme => theme.id === from.theme)) next.theme = from.theme
    }
    try { localStorage.setItem(OPEN_STORAGE, keyOf(source)) } catch { /* the session still opens */ }
    return next
  }
  const stylos = (from?: Editor) => start(stylosSource(untrack(() => snapshot)), from)
  let reopen: string | null = null
  try { const kept = localStorage.getItem(OPEN_STORAGE); if (kept?.startsWith(SERVER)) reopen = kept.slice(SERVER.length) } catch { /* nothing kept */ }
  /** A kept project that no longer opens must not lock Stylos out. */
  function first() {
    const record = untrack(() => initialRecord)
    let opened: Editor
    try { opened = record ? start(projectSource(record, untrack(() => store))) : stylos() }
    catch (error) {
      opened = stylos()
      opened.notice = `${record?.name} could not be opened: ${(error as Error).message}`
    }
    // Stylos holds the place of a server project until the session is known, and must not forget it.
    if (reopen) try { localStorage.setItem(OPEN_STORAGE, SERVER + reopen) } catch { /* the session still opens */ }
    if (untrack(() => initialNotice)) opened.notice = untrack(() => initialNotice)
    return opened
  }
  let importing = $state.raw<TokenInput[] | null>(null)
  let editor = $state.raw(first())
  let projects = $state.raw(untrack(() => initialProjects))
  let serverProjects = $state.raw<ProjectSummary[]>([])
  let busy = $state(false)

  const server = new Server()
  const serverStore = $derived(server.session ? createServerStore({ csrf: server.session.csrf }) : null)
  $effect(() => {
    const remote = serverStore
    if (!remote) { serverProjects = []; return }
    let active = true
    remote.list().then(list => {
      if (!active) return
      serverProjects = list
      const id = reopen
      reopen = null
      if (id && list.some(item => item.id === id) && !editor.source.record) void switchTo(SERVER + id)
    }).catch(error => { if (active) editor.notice = `Server projects could not be listed: ${(error as Error).message}` })
    return () => { active = false }
  })

  async function task(work: () => Promise<void>) {
    if (busy) return
    busy = true
    try { await work() }
    catch (error) { editor.notice = (error as Error).message }
    finally { busy = false }
  }
  /** Every write of the open project's draft lands before it is closed or saved. */
  const settle = async () => { await (editor.source as Source & { settled?: () => Promise<void> }).settled?.() }
  async function refresh(place: ProjectStore | null) {
    if (place === store) projects = await store.list()
    else if (place && place === serverStore) serverProjects = await place.list()
  }
  function openRecord(record: ProjectRecord, place: ProjectStore, from?: Editor) {
    editor = start(projectSource(record, place), from)
  }
  const where = (place: ProjectStore) => place.kind === 'server' ? 'on the server' : place.lasting ? 'in this browser' : 'in this page'
  /** A new project in `place` — this browser unless said otherwise — opened at once. */
  function addProject(project: Project, { place = store, draft = null, notice = `${project.name} is now kept ${where(place)}.` }: { place?: ProjectStore; draft?: Project | null; notice?: string } = {}) {
    void task(async () => {
      const record = await place.create(project, draft)
      await settle()
      await refresh(place)
      openRecord(record, place, editor)
      editor.notice = notice
    })
  }
  const switchTo = (key: string) => task(async () => {
    await settle()
    if (key === STYLOS_ID) { editor = stylos(editor); return }
    const remote = key.startsWith(SERVER)
    const place = remote ? serverStore : store
    if (!place) throw new Error('Sign in to open server projects.')
    openRecord(await place.open(remote ? key.slice(SERVER.length) : key), place, editor)
  })
  /** Reopen the project after `work`, keeping edits made while it ran as its draft. */
  async function reopenAfter(work: (project: Project) => Promise<ProjectRecord>) {
    const place = editor.source.store
    if (!place) return null
    await settle()
    const project = editor.project
    const next = await work(project)
    await refresh(place)
    const later = editor.project
    openRecord(later === project ? next : { ...next, draft: later }, place, editor)
    return { record: next, kept: later !== project }
  }
  const save = () => task(async () => {
    const record = editor.source.record, place = editor.source.store
    if (!record || !place) return
    const done = await reopenAfter(project => place.save(record.id, project, record.revision))
    if (done) editor.notice = `${done.record.name} saved as a new revision.${done.kept ? ' Edits made since are kept as its draft.' : ''}`
  })
  const publish = () => task(async () => {
    const record = editor.source.record, place = editor.source.store
    if (!record || !place?.publish) return
    // What is published is the saved revision; the draft, if any, stays a draft.
    const done = await reopenAfter(async project => ({ ...(await place.publish!(record.id, record.revision)), draft: project === editor.base ? null : project }))
    if (done) editor.notice = `${done.record.name} published. Its address now serves the saved revision.`
  })
  // Project actions by list key: STYLOS_ID, a browser id, or SERVER + a server id.
  const placeOf = (key: string) => key.startsWith(SERVER) ? serverStore : store
  const idOf = (key: string) => key.startsWith(SERVER) ? key.slice(SERVER.length) : key
  /** What a project holds now: the open one's draft, a kept one's draft or saved revision. */
  async function contentOf(key: string): Promise<Project> {
    if (key === keyOf(editor.source)) return editor.project
    if (key === STYLOS_ID) return stylosSource(untrack(() => snapshot)).restore()
    const place = placeOf(key)
    if (!place) throw new Error('Sign in to reach server projects.')
    const record = await place.open(idOf(key))
    return record.draft ?? record.saved
  }
  const duplicate = (key: string) => task(async () => {
    const copy = structuredClone(await contentOf(key))
    delete copy.source
    copy.name = `${copy.name} copy`
    const place = key === STYLOS_ID ? store : placeOf(key) ?? store
    const record = await place.create(copy)
    await settle()
    await refresh(place)
    openRecord(record, place, editor)
    editor.notice = `${copy.name} created and opened.`
  })
  const downloadProject = (key: string) => task(async () => {
    const project = await contentOf(key)
    const file = `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'}.colors.json`
    download(file, JSON.stringify(project, null, 2) + '\n')
  })
  const copyToServer = (key: string) => task(async () => {
    if (!serverStore) throw new Error('Sign in to copy a project to the server.')
    const open = key === keyOf(editor.source)
    if (open) await settle()
    const record = await store.open(idOf(key))
    const draft = open ? (editor.changes.length ? editor.project : null) : record.draft
    await serverStore.create(open ? editor.base : record.saved, draft)
    await refresh(serverStore)
    editor.notice = `${record.name} copied to the server${draft ? ', with its unsaved changes as its draft' : ''}. The copy in this browser stays.`
  })
  /** A rename is a revision of its own; unsaved edits stay a draft, renamed too. */
  const rename = (key: string, name: string) => task(async () => {
    const place = placeOf(key)
    if (!place) throw new Error('Sign in to rename server projects.')
    const open = key === keyOf(editor.source)
    if (open) await settle()
    const record = await place.open(idOf(key))
    const next = await place.save(record.id, { ...record.saved, name }, record.revision)
    // The open project's draft is read after the requests, so edits made while
    // they ran are kept, as Save keeps them.
    const draft = open ? (editor.changes.length ? editor.project : null) : record.draft
    const kept = draft ? { ...draft, name } : null
    if (kept) await place.keepDraft(record.id, kept)
    await refresh(place)
    if (open) {
      const latest = editor.changes.length ? { ...editor.project, name } : null
      openRecord({ ...next, draft: latest }, place, editor)
    }
    editor.notice = `${record.name} renamed ${name}.`
  })
  /** Signing out closes a server project: its store no longer has a session to write with. */
  const signOut = () => task(async () => {
    // The server project is closed before the session ends, so no edit can be
    // made to it that its store could no longer keep.
    if (editor.source.store?.kind === 'server') {
      await settle()
      editor = stylos(editor)
    }
    await server.signOut()
    editor.notice = 'Signed out. Your browser draft is still here.'
  })
  const remove = (key: string) => task(async () => {
    const place = placeOf(key)
    if (!place) throw new Error('Sign in to delete server projects.')
    const record = await place.open(idOf(key))
    if (!window.confirm(`Delete ${record.name} and its revisions ${where(place)}? Download it first if you need it.`)) return
    const open = key === keyOf(editor.source)
    if (open) await settle()
    await place.remove(record.id, record.revision)
    await refresh(place)
    if (open) editor = stylos(editor)
    editor.notice = `${record.name} deleted.`
  })
  const newProject = (name: string) => {
    try { addProject(emptyProject(name), { notice: `${name.trim()} created: Light and Dark, one neutral ramp. Add roles in Semantic.` }) }
    catch (error) { editor.notice = (error as Error).message }
  }
  let choosingProject = $state(false)
  let showingHistory = $state(false)
  const VIEWS = $derived<View[]>(editor.scale ? ['Palette', 'Semantic', 'Special', 'Changes'] : ['Palette', 'Semantic', 'Changes'])
  const viewLabel = (view: View) => view === 'Special' && !editor.isStylos ? 'Families' : view
  let fileInput: HTMLInputElement
  let exporting = $state(false)

  $effect(() => { document.documentElement.dataset.theme = editor.chromeTheme })
  $effect(() => editor.persist())

  function shortcut(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null
    const textInput = target instanceof HTMLTextAreaElement || target?.isContentEditable ||
      target instanceof HTMLSelectElement || target instanceof HTMLInputElement && !['range', 'number', 'color', 'checkbox', 'button'].includes(target.type)
    if (textInput || !(event.ctrlKey || event.metaKey) || event.altKey) return
    const key = event.key.toLowerCase()
    if (key !== 'z' && key !== 'y') return
    event.preventDefault()
    if (key === 'y' || event.shiftKey) editor.redo()
    else editor.undo()
  }
  function holdGrayscale(event: KeyboardEvent) {
    // Physical B also works with a non-Latin keyboard layout.
    if (event.code !== 'KeyB' || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const target = event.target
    if (target instanceof HTMLElement && (target.closest('input:not([type="range"], [type="checkbox"], [type="radio"]), textarea, select') || target.isContentEditable)) return
    event.preventDefault()
    editor.grayscaleHeld = true
  }
  function release() {
    editor.endEdit()
    editor.grayscaleHeld = false
  }
</script>

<svelte:window onkeydown={event => { shortcut(event); holdGrayscale(event) }}
  onkeyup={event => { if (event.code === 'KeyB') editor.grayscaleHeld = false }}
  onpointerup={editor.endEdit} onpointercancel={editor.endEdit} onblur={release} />
<svelte:document onvisibilitychange={() => { if (document.hidden) editor.grayscaleHeld = false }} />

<div class="app-shell">
  <header class="app-header">
    <div class="header-path">
      <ColorsSignature accessibleName="Colors projects" onclick={() => { choosingProject = true }} />
      <span class="header-divider" aria-hidden="true"></span>
      <ProjectBar {editor} {server} onProjects={() => { choosingProject = true }} onSignOut={signOut} />
    </div>
    <div class="header-actions">
      <span title="Open token files, a project file or a Stylos draft">
        <Button variant="ghost" tone="base" size="small" labelText="Import" hasLeadingIcon onclick={() => fileInput.click()}>
          {#snippet leadingIcon()}<Icon name="download" />{/snippet}
        </Button>
      </span>
      <input bind:this={fileInput} hidden type="file" accept=".json,application/json" multiple
        onchange={event => { void editor.loadFiles([...event.currentTarget.files ?? []]); event.currentTarget.value = '' }} />
      <Button variant="outline" tone="base" size="small" labelText="Export for Figma" hasLeadingIcon onclick={() => { exporting = true }}>
        {#snippet leadingIcon()}<Icon name="upload" />{/snippet}
      </Button>
      <Button size="small" labelText={editor.editedCount ? `Review changes (${editor.editedCount})` : 'Review changes'} onclick={() => { editor.view = 'Changes' }} />
    </div>
  </header>

  {#if choosingProject}
    <ProjectsWindow {projects} {serverProjects} signedIn={Boolean(serverStore)} current={keyOf(editor.source)} {busy}
      onClose={() => { choosingProject = false }} onOpen={switchTo} onNew={newProject} onImport={() => fileInput.click()}
      onRename={rename} onDuplicate={duplicate} onDownload={downloadProject} onRemove={remove} onCopyToServer={copyToServer} />
  {/if}
  {#if showingHistory && editor.source.record && editor.source.store}
    <HistoryWindow store={editor.source.store} record={editor.source.record} onClose={() => { showingHistory = false }}
      onCompare={(project, label) => { editor.reference = { project, label }; editor.view = 'Changes' }}
      onRestore={(project, label) => editor.restore(project, label)} />
  {/if}
  {#if exporting && editor.isStylos}<FigmaExport {editor} onClose={() => { exporting = false }} />
  {:else if exporting}<ProjectExport {editor} onClose={() => { exporting = false }} />{/if}
  {#if importing}
    <ImportReview inputs={importing} onClose={() => { importing = null }}
      onCreate={(project, notice) => { importing = null; addProject(project, { notice }) }} />
  {/if}
  <nav class="workspace-toolbar" aria-label="Views and preview">
    <div class="view-tabs"><TabsHorizontal size="medium" bind:value={editor.view} accessibleName="Color views">
      {#snippet tabsSlot()}
        {#each VIEWS as item (item)}
          <TabItem value={item} labelText={viewLabel(item)} id={`tab-${item}`} controls="view-panel" />
        {/each}
      {/snippet}
    </TabsHorizontal></div>
    <div class="editing-toolbar">
      <div class="history-controls" role="group" aria-label="Edit history">
        <ButtonIcon variant="ghost" tone="base" size="small" accessibleName="Undo"
          state={editor.history.past.length ? 'default' : 'disabled'} onclick={editor.undo}>{#snippet icon()}<Icon name="undo" />{/snippet}</ButtonIcon>
        <ButtonIcon variant="ghost" tone="base" size="small" accessibleName="Redo"
          state={editor.history.future.length ? 'default' : 'disabled'} onclick={editor.redo}>{#snippet icon()}<Icon name="redo" />{/snippet}</ButtonIcon>
      </div>
      <span class="toolbar-divider" aria-hidden="true"></span>
      <span title={`Preview lightness in ${editor.space.toUpperCase()} without chroma. Hold B for a temporary preview.`}>
        <ToggleLabel size="small" labelText="Grayscale"
          bind:isChecked={() => editor.grayscale ? 'true' : 'false', checked => { editor.grayscalePinned = checked === 'true' }} />
      </span>
      {#key editor.themes.map(theme => theme.id).join()}
        <Switcher size="small" tone="primary" bind:value={editor.theme} accessibleName="Palette theme">
          {#each editor.themes as theme (theme.id)}
            {#if theme.id === 'light' || theme.id === 'dark'}
              <SwitcherItem value={theme.id} labelText={theme.name} hasLeadingIcon>{#snippet leadingIcon()}<Icon name={theme.id === 'light' ? 'light_mode' : 'dark_mode'} />{/snippet}</SwitcherItem>
            {:else}<SwitcherItem value={theme.id} labelText={theme.name} />{/if}
          {/each}
        </Switcher>
      {/key}
    </div>
  </nav>

  <main>
    {#if editor.notice}
      <div class="notice">
        <AlertInline size="small" hasHeading={false} hasCloseButton closeAccessibleName="Dismiss message" hasIcon={false}
          hasButtons={Boolean(editor.recovery)} primaryButtonText="Download saved draft" secondaryButtonText="Dismiss"
          onprimaryclick={() => download(`saved-${editor.source.draftName}`, editor.recovery)}
          onsecondaryclick={() => { editor.notice = '' }} onclose={() => { editor.notice = '' }}>{editor.notice}</AlertInline>
      </div>
    {/if}

    <!-- Kept mounted while Stylos is open, so a save in flight is not lost on a tab switch. -->
    {#if editor.isStylos}<div hidden={editor.view !== 'Changes'}><ServerWorkspace {editor} {server} /></div>{/if}

    <div id="view-panel" role="tabpanel" aria-labelledby={`tab-${editor.view}`}>
      {#if editor.view === 'Palette'}<PaletteView {editor} />
      {:else if editor.view === 'Changes'}
        <ProjectActions {editor} {busy} onHistory={() => { showingHistory = true }} onSave={save} onPublish={publish} />
        <ChangesView {editor} />
      {:else}<RolesView {editor} special={editor.view === 'Special'} />{/if}
    </div>
  </main>

  <footer class="app-footer">
    <span>{editor.editedCount ? `${editor.editedCount} edited values · ` : ''}{editor.storageAvailable ? editor.source.store?.kind === 'server' ? 'Draft saved on the server' : editor.isStylos || store.lasting ? 'Draft saved in this browser' : 'Draft kept until this page closes' : 'Download the draft to keep it'}</span>
    <span class="footer-credit">Color engine & graphs adapted from <Link size="small" tone="base" href="https://github.com/ardov/huetone" labelText="Huetone" /> · <Link size="small" tone="base" href="./LICENSE.huetone.txt" labelText="MIT" /></span>
  </footer>
</div>
