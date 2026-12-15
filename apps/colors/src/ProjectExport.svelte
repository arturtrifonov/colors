<script lang="ts">
  // Any project's Figma files (PLAN.md §6): one DTCG document per collection and
  // mode, laid out as the project keeps it. Stylos has its own dialog,
  // FigmaExport.svelte, with the plugin transfer.
  import { Button, Modal } from '@stylos/ui'
  import { createProjectFigmaFiles, layoutOf } from './figma-export.mjs'
  import { createFigmaTransfer } from './figma-transfer.mjs'
  import { download } from './editor.svelte'
  import type { Editor } from './editor.svelte'

  let { editor, onClose }: { editor: Editor; onClose: () => void } = $props()
  let isOpen = $state(true)
  const files = $derived.by(() => {
    try { return { list: createProjectFigmaFiles(editor.project), problem: '' } }
    catch (error) { return { list: [], problem: (error as Error).message } }
  })
  const collections = $derived(layoutOf(editor.project).collections)
  const imported = $derived(Boolean(editor.project.figma))
  const save = (file: { name: string; document: unknown }) => download(file.name, JSON.stringify(file.document, null, 2) + '\n')
  // Palettes first, so the roles' aliases find their variables.
  const ordered = $derived([...collections].sort((a, b) => Number(a.holds === 'roles') - Number(b.holds === 'roles')))
</script>

<Modal size="small" width="min(760px, 100%)" headingText="Export for Figma" bind:isOpen closeAccessibleName="Close export" onclose={onClose}
  hasPrimaryButton={false} secondaryButtonText="Close" onsecondaryclick={() => { isOpen = false; onClose() }}>
  <div class="export-window">
  <p class="export-instructions">Standard DTCG JSON for Figma Variables, one file per collection and mode. Create or select each collection below and use <strong>Import mode</strong> for its modes, palettes first so the roles’ aliases find their variables.
    {imported ? 'The collections are the ones this project was imported from.' : 'The collections are the default ones: a palette and a role collection with a mode per theme.'}</p>
  {#if files.problem}<p class="import-note projects-problem">{files.problem}</p>{/if}
  <div class="native-export-files">
    {#each ordered as collection (collection.name)}
      <div class="native-export-row">
        <div><code>{collection.name}</code><span>{collection.holds === 'palette' ? 'Palette' : collection.holds === 'roles' ? 'Roles' : 'Palette and roles'} · {files.list.filter(file => file.collection === collection.name).map(file => `${file.mode}: ${file.count}`).join(' · ')}</span></div>
        <div>
          {#each files.list.filter(file => file.collection === collection.name) as file (file.name)}
            <Button variant="outline" tone="base" size="extra small" labelText={`${file.mode} JSON`} onclick={() => save(file)} />
          {/each}
        </div>
      </div>
    {/each}
  </div>
  <p class="export-note">Files hold the project as it is now, its unsaved edits included, in every theme. Roles keep their aliases and opacity; grayscale preview does not change exported colours.</p>
  <div class="native-export-row">
    <div><strong>Figma plugin</strong><span>A published project is read by the plugin from its address. For one not published, its local JSON option takes this transfer.</span></div>
    <div><Button variant="outline" tone="base" size="extra small" labelText="Download plugin transfer" state={files.problem ? 'disabled' : 'default'}
      onclick={() => download(`${editor.project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'}.figma-transfer.json`, JSON.stringify(createFigmaTransfer(editor.project), null, 2) + '\n')} /></div>
  </div>
  </div>
</Modal>
