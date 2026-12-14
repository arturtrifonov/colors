<script lang="ts">
  import { untrack } from 'svelte'
  import { Button, ButtonIcon, Icon, Link, Switcher, SwitcherItem, TabItem, TabsHorizontal, AlertInline, ToggleLabel } from '@stylos/ui'
  import { Editor, download } from './editor.svelte'
  import type { View } from './editor.svelte'
  import type { Snapshot } from './model.mjs'
  import type { Project } from './project.mjs'
  import { PROJECT_STORAGE, projectSource, savedProjectSource, stylosSource } from './source.mjs'
  import type { Source } from './source.mjs'
  import ChangesView from './ChangesView.svelte'
  import FigmaExport from './FigmaExport.svelte'
  import PaletteView from './PaletteView.svelte'
  import RolesView from './RolesView.svelte'
  import ServerWorkspace from './ServerWorkspace.svelte'

  let { snapshot }: { snapshot: Snapshot } = $props()
  // The snapshot is fixed for the session: a new Stylos source means a new load.
  // A project left open in this browser comes back; otherwise Stylos opens.
  function start(source: Source) {
    const next = new Editor(source)
    next.onProject = openProject
    return next
  }
  /** A project kept in this browser that no longer opens must not lock Stylos out. */
  function first() {
    try {
      const saved = savedProjectSource()
      if (saved) return start(saved)
    } catch (error) {
      try { localStorage.removeItem(PROJECT_STORAGE) } catch { /* nothing kept */ }
      const fallback = start(stylosSource(untrack(() => snapshot)))
      fallback.notice = `The project kept in this browser could not be opened and was closed: ${(error as Error).message}`
      return fallback
    }
    return start(stylosSource(untrack(() => snapshot)))
  }
  let editor = $state.raw(first())
  function openProject(project: Project) {
    try {
      // The session must open before it replaces the one kept in this browser.
      const next = start(projectSource(project))
      try { localStorage.setItem(PROJECT_STORAGE, JSON.stringify({ base: project, project })) } catch { /* the session still opens */ }
      editor = next
      editor.notice = `${project.name} opened. Its draft is kept in this browser; Save draft downloads it.`
    } catch (error) { editor.notice = `This project cannot be opened: ${(error as Error).message}` }
  }
  function backToStylos() {
    if (editor.editedCount && !window.confirm(`Close ${editor.source.name}? Download its draft first if you need it.`)) return
    try { localStorage.removeItem(PROJECT_STORAGE) } catch { /* nothing kept */ }
    editor = start(stylosSource(untrack(() => snapshot)))
  }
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
      {#if !editor.isStylos}<Button variant="ghost" tone="base" size="small" labelText="Back to Stylos" onclick={backToStylos} />{/if}
      <Button variant="outline" tone="base" size="small" labelText="Open JSON…" hasLeadingIcon onclick={() => fileInput.click()}>
        {#snippet leadingIcon()}<Icon name="file_open" />{/snippet}
      </Button>
      <input bind:this={fileInput} hidden type="file" accept=".json,application/json"
        onchange={event => { void editor.loadFile(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
      {#if editor.isStylos}<Button variant="outline" tone="base" size="small" labelText="Export for Figma…" onclick={() => { exporting = true }} />{/if}
      <Button size="small" labelText={`Save draft · ${editor.editedCount}`} hasLeadingIcon state={editor.editedCount || !editor.isStylos ? 'default' : 'disabled'}
        onclick={() => { const file = editor.draftFile(); download(file.name, file.content) }}>
        {#snippet leadingIcon()}<Icon name="download" />{/snippet}
      </Button>
    </div>
  </header>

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
    <span>{editor.editedCount ? `${editor.editedCount} edited values · ` : ''}{editor.storageAvailable ? 'Draft saved in this browser' : 'Save a file to keep your draft'}</span>
    <span class="footer-credit">Color engine & graphs adapted from <Link size="small" tone="base" href="https://github.com/ardov/huetone" labelText="Huetone" /> · <Link size="small" tone="base" href="./LICENSE.huetone.txt" labelText="MIT" /></span>
  </footer>
</div>
