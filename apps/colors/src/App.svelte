<script lang="ts">
  import { untrack } from 'svelte'
  import { Button, ButtonIcon, Icon, Link, Switcher, SwitcherItem, TabItem, TabsHorizontal, AlertInline, ToggleLabel } from '@stylos/ui'
  import { Editor, download } from './editor.svelte'
  import type { View } from './editor.svelte'
  import type { Snapshot } from './model.mjs'
  import type { Project } from './project.mjs'
  import { OPEN_STORAGE, STYLOS_ID, projectSource, stylosSource } from './source.mjs'
  import type { Source } from './source.mjs'
  import type { ProjectRecord, ProjectStore, ProjectSummary } from './storage.mjs'
  import ChangesView from './ChangesView.svelte'
  import FigmaExport from './FigmaExport.svelte'
  import PaletteView from './PaletteView.svelte'
  import ProjectBar from './ProjectBar.svelte'
  import RolesView from './RolesView.svelte'
  import ServerWorkspace from './ServerWorkspace.svelte'

  let { snapshot, store, initialProjects, initialRecord, initialNotice = '' }: {
    snapshot: Snapshot; store: ProjectStore; initialProjects: ProjectSummary[]; initialRecord: ProjectRecord | null; initialNotice?: string
  } = $props()
  // The snapshot and the store are fixed for the page. The project open last in
  // this browser comes back; otherwise Stylos opens.
  function start(source: Source, from?: Editor) {
    const next = new Editor(source)
    next.onProject = addProject
    if (from) {
      next.view = from.view === 'Special' && !next.scale ? 'Palette' : from.view
      if (next.themes.some(theme => theme.id === from.theme)) next.theme = from.theme
    }
    try { localStorage.setItem(OPEN_STORAGE, source.record?.id ?? STYLOS_ID) } catch { /* the session still opens */ }
    return next
  }
  const stylos = (from?: Editor) => start(stylosSource(untrack(() => snapshot)), from)
  /** A kept project that no longer opens must not lock Stylos out. */
  function first() {
    const record = untrack(() => initialRecord)
    let opened: Editor
    try { opened = record ? start(projectSource(record, untrack(() => store))) : stylos() }
    catch (error) {
      opened = stylos()
      opened.notice = `${record?.name} could not be opened: ${(error as Error).message}`
    }
    if (untrack(() => initialNotice)) opened.notice = untrack(() => initialNotice)
    return opened
  }
  let editor = $state.raw(first())
  let projects = $state.raw(untrack(() => initialProjects))
  let busy = $state(false)

  async function task(work: () => Promise<void>) {
    if (busy) return
    busy = true
    try { await work() }
    catch (error) { editor.notice = (error as Error).message }
    finally { busy = false }
  }
  /** Every write of the open project's draft lands before it is closed or saved. */
  const settle = async () => { await (editor.source as Source & { settled?: () => Promise<void> }).settled?.() }
  const refresh = async () => { projects = await store.list() }
  function openRecord(record: ProjectRecord, from?: Editor) {
    editor = start(projectSource(record, store), from)
  }
  function addProject(project: Project, notice = `${project.name} is now kept in ${store.lasting ? 'this browser' : 'this page'}.`) {
    void task(async () => {
      const record = await store.create(project)
      await settle()
      await refresh()
      openRecord(record, editor)
      editor.notice = notice
    })
  }
  const switchTo = (id: string) => task(async () => {
    await settle()
    if (id === STYLOS_ID) { editor = stylos(editor); return }
    openRecord(await store.open(id), editor)
  })
  const save = () => task(async () => {
    const record = editor.source.record
    if (!record) return
    await settle()
    const project = editor.project
    const saved = await store.save(record.id, project, record.revision)
    await refresh()
    // Edits made while the save was under way stay as the new revision's draft.
    const later = editor.project
    openRecord(later === project ? saved : { ...saved, draft: later }, editor)
    editor.notice = `${saved.name} saved as a new revision.${later === project ? '' : ' Edits made since are kept as its draft.'}`
  })
  function duplicate() {
    const copy = structuredClone(editor.project)
    delete copy.source
    copy.name = `${editor.source.name} copy`
    addProject(copy, `${copy.name} created from ${editor.source.name}${editor.changes.length ? ', with its unsaved changes' : ''}.`)
  }
  const remove = () => task(async () => {
    const record = editor.source.record
    if (!record || !window.confirm(`Delete ${record.name} and its revisions from ${store.lasting ? 'this browser' : 'this page'}? Download it first if you need it.`)) return
    await settle()
    await store.remove(record.id)
    await refresh()
    editor = stylos(editor)
    editor.notice = `${record.name} deleted.`
  })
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
    <div class="wordmark">stylos<span class="wordmark-divider"></span><span>Colors</span></div>
    <h1 class="header-title">{editor.isStylos ? 'The system, in color.' : editor.source.name}</h1>
    <div class="header-actions">
      <Button variant="outline" tone="base" size="small" labelText="Open JSON…" hasLeadingIcon onclick={() => fileInput.click()}>
        {#snippet leadingIcon()}<Icon name="file_open" />{/snippet}
      </Button>
      <input bind:this={fileInput} hidden type="file" accept=".json,application/json"
        onchange={event => { void editor.loadFile(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
      {#if editor.isStylos}<Button variant="outline" tone="base" size="small" labelText="Export for Figma…" onclick={() => { exporting = true }} />{/if}
      <Button variant={editor.isStylos ? 'base' : 'outline'} tone={editor.isStylos ? 'primary' : 'base'} size="small" labelText={editor.isStylos ? `Save draft · ${editor.editedCount}` : 'Download'} hasLeadingIcon state={editor.editedCount || !editor.isStylos ? 'default' : 'disabled'}
        onclick={() => { const file = editor.draftFile(); download(file.name, file.content) }}>
        {#snippet leadingIcon()}<Icon name="download" />{/snippet}
      </Button>
    </div>
  </header>

  <ProjectBar {editor} {store} {projects} {busy} onSwitch={switchTo} onSave={save} onDuplicate={duplicate} onRemove={remove} />
  {#if exporting && editor.isStylos}<FigmaExport {editor} onClose={() => { exporting = false }} />{/if}
  {#if editor.isStylos}<ServerWorkspace {editor} />{/if}

  <main>
    <div class="workspace-toolbar">
      <div class="view-tabs"><TabsHorizontal size="small" bind:value={editor.view} accessibleName="Color views">
        {#snippet tabsSlot()}
          {#each VIEWS as item (item)}
            <TabItem value={item} labelText={viewLabel(item)} id={`tab-${item}`} controls="view-panel"
              hasBadge={item === 'Changes' && editor.editedCount > 0} numberText={String(editor.editedCount)} />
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
        <span title={`Preview lightness in ${editor.space.toUpperCase()} without chroma. Hold B for a temporary preview.`}>
          <ToggleLabel size="small" labelText="Grayscale"
            bind:isChecked={() => editor.grayscale ? 'true' : 'false', checked => { editor.grayscalePinned = checked === 'true' }} />
        </span>
        {#key editor.themes.map(theme => theme.id).join()}
          <Switcher size="small" bind:value={editor.theme} accessibleName="Palette theme">
            {#each editor.themes as theme (theme.id)}
              {#if theme.id === 'light' || theme.id === 'dark'}
                <SwitcherItem value={theme.id} labelText={theme.name} hasLeadingIcon>{#snippet leadingIcon()}<Icon name={theme.id === 'light' ? 'light_mode' : 'dark_mode'} />{/snippet}</SwitcherItem>
              {:else}<SwitcherItem value={theme.id} labelText={theme.name} />{/if}
            {/each}
          </Switcher>
        {/key}
        <span title="Reset all changes in every theme. This can be undone.">
          <Button variant="outline" tone="base" size="small" labelText="Reset changes" state={editor.editedCount || editor.recovery ? 'default' : 'disabled'} onclick={editor.reset} />
        </span>
      </div>
    </div>

    {#if editor.notice}
      <div class="notice">
        <AlertInline size="small" hasHeading={false} hasCloseButton closeAccessibleName="Dismiss message" hasIcon={false}
          hasButtons={Boolean(editor.recovery)} primaryButtonText="Download saved draft" secondaryButtonText="Dismiss"
          onprimaryclick={() => download(`saved-${editor.source.draftName}`, editor.recovery)}
          onsecondaryclick={() => { editor.notice = '' }} onclose={() => { editor.notice = '' }}>{editor.notice}</AlertInline>
      </div>
    {/if}

    <div id="view-panel" role="tabpanel" aria-labelledby={`tab-${editor.view}`}>
      {#if editor.view === 'Palette'}<PaletteView {editor} />
      {:else if editor.view === 'Changes'}<ChangesView {editor} />
      {:else}<RolesView {editor} special={editor.view === 'Special'} />{/if}
    </div>
  </main>

  <footer class="app-footer">
    <span>{editor.editedCount ? `${editor.editedCount} edited values · ` : ''}{editor.storageAvailable ? editor.isStylos || store.lasting ? 'Draft saved in this browser' : 'Draft kept until this page closes' : 'Download the draft to keep it'}</span>
    <span class="footer-credit">Color engine & graphs adapted from <Link size="small" tone="base" href="https://github.com/ardov/huetone" labelText="Huetone" /> · <Link size="small" tone="base" href="./LICENSE.huetone.txt" labelText="MIT" /></span>
  </footer>
</div>
