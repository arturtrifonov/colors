<script lang="ts">
  // Every project the editor can open (PLAN.md §5): Stylos, this browser's and,
  // signed in, the server's; a new empty project and an import start here.
  import { Button, InputText, Modal, Tag } from '@stylos/ui'
  import type { ProjectSummary } from './storage.mjs'
  import { STYLOS_ID } from './source.mjs'

  type Row = { key: string; name: string; place: string; updatedAt: string | null; drafted: boolean; server: boolean; stylos: boolean }
  let { projects, serverProjects, signedIn, current, busy, onClose, onOpen, onNew, onImport, onRename, onDuplicate, onDownload, onRemove, onCopyToServer }: {
    projects: ProjectSummary[]; serverProjects: ProjectSummary[]; signedIn: boolean; current: string; busy: boolean; onClose: () => void
    onOpen: (key: string) => void; onNew: (name: string) => void; onImport: () => void; onRename: (key: string, name: string) => void
    onDuplicate: (key: string) => void; onDownload: (key: string) => void; onRemove: (key: string) => void; onCopyToServer: (key: string) => void
  } = $props()
  const SERVER = 'server:'
  let isOpen = $state(true)
  let creating = $state(false)
  let newName = $state('')
  let renaming = $state('')
  let renamed = $state('')
  const rows = $derived<Row[]>([
    { key: STYLOS_ID, name: 'Stylos', place: 'Built in', updatedAt: null, drafted: false, server: false, stylos: true },
    ...projects.map(item => ({ key: item.id, name: item.name, place: 'This browser', updatedAt: item.updatedAt, drafted: item.drafted, server: false, stylos: false })),
    ...serverProjects.map(item => ({ key: SERVER + item.id, name: item.name, place: 'Server', updatedAt: item.updatedAt, drafted: item.drafted, server: true, stylos: false })),
  ])
  const ready = (enabled: boolean) => enabled && !busy ? 'default' as const : 'disabled' as const
  const close = () => { isOpen = false; onClose() }
  const act = (work: () => void) => () => { work(); close() }
  function startRename(row: Row) { renaming = row.key; renamed = row.name }
  function finishRename(row: Row) {
    const name = renamed.trim()
    if (name && name !== row.name) onRename(row.key, name)
    renaming = ''
  }
</script>

<Modal size="small" width="min(980px, 100%)" headingText="Projects" bind:isOpen closeAccessibleName="Close projects" onclose={onClose}
  hasPrimaryButton={false} secondaryButtonText="Close" onsecondaryclick={close}>
  <div class="projects-window">
    <div class="projects-start">
      {#if creating}
        <InputText size="small" labelText="Name of the new project" bind:value={newName} hasPlaceholder placeholderText="My colours" />
        <Button size="small" tone="primary" labelText="Create" state={ready(Boolean(newName.trim()))} onclick={act(() => onNew(newName.trim()))} />
        <Button variant="ghost" tone="base" size="small" labelText="Cancel" onclick={() => { creating = false }} />
      {:else}
        <Button size="small" tone="primary" labelText="New project" state={ready(true)} onclick={() => { creating = true }} />
        <Button variant="outline" tone="base" size="small" labelText="Import token files…" state={ready(true)} onclick={act(onImport)} />
        <span class="import-note">A new project starts with Light and Dark and one neutral ramp; an import starts from a Figma variable export or DTCG files.</span>
      {/if}
    </div>
    <table class="import-table projects-table">
      <thead><tr><th scope="col">Project</th><th scope="col">Kept</th><th scope="col">Saved</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>
        {#each rows as row (row.key)}
          <tr class:current={row.key === current}>
            <th scope="row">
              {#if renaming === row.key}
                <div class="projects-rename">
                  <InputText size="extra small" labelText="New name" hasLabel={false} accessibleName={`New name for ${row.name}`} bind:value={renamed} />
                  <Button size="extra small" tone="primary" labelText="Rename" state={ready(Boolean(renamed.trim()))} onclick={() => finishRename(row)} />
                  <Button variant="ghost" tone="base" size="extra small" labelText="Cancel" onclick={() => { renaming = '' }} />
                </div>
              {:else}
                <span class="projects-name">{row.name}</span>
                {#if row.key === current}<Tag size="extra small" tone="primary" textCase="original" labelText="open" />{/if}
                {#if row.drafted}<Tag size="extra small" tone="base" textCase="original" labelText="unsaved draft" />{/if}
              {/if}
            </th>
            <td>{row.place}</td>
            <td>{row.updatedAt ? new Date(row.updatedAt).toLocaleString() : '—'}</td>
            <td class="projects-actions">
              {#if row.key !== current}<Button variant="outline" tone="base" size="extra small" labelText="Open" state={ready(true)} onclick={act(() => onOpen(row.key))} />{/if}
              {#if !row.stylos}<Button variant="ghost" tone="base" size="extra small" labelText="Rename" state={ready(true)} onclick={() => startRename(row)} />{/if}
              <Button variant="ghost" tone="base" size="extra small" labelText="Duplicate" state={ready(true)} onclick={act(() => onDuplicate(row.key))} />
              {#if !row.stylos}<Button variant="ghost" tone="base" size="extra small" labelText="Download" state={ready(true)} onclick={() => onDownload(row.key)} />{/if}
              {#if !row.stylos && !row.server && signedIn}<Button variant="ghost" tone="base" size="extra small" labelText="Copy to server" state={ready(true)} onclick={act(() => onCopyToServer(row.key))} />{/if}
              {#if !row.stylos}<Button variant="ghost" tone="danger" size="extra small" labelText="Delete" state={ready(true)} onclick={() => onRemove(row.key)} />{/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if !signedIn}<p class="import-note">Sign in to see the projects kept on the server.</p>{/if}
  </div>
</Modal>
