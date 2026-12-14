<script lang="ts">
  // Which project is open, and what can be done to it as a whole. The list of
  // projects proper is step 5 of PLAN.md §4.4; this is the least that lets
  // several projects be kept and switched.
  import { Button, DropdownItemDefault, Select } from '@stylos/ui'
  import type { Editor } from './editor.svelte'
  import type { ProjectStore, ProjectSummary } from './storage.mjs'
  import { STYLOS_ID } from './source.mjs'

  let { editor, store, projects, busy, onSwitch, onSave, onDuplicate, onRemove }: {
    editor: Editor; store: ProjectStore; projects: ProjectSummary[]; busy: boolean
    onSwitch: (id: string) => void; onSave: () => void; onDuplicate: () => void; onRemove: () => void
  } = $props()
  const current = $derived(editor.source.record?.id ?? STYLOS_ID)
  const options = $derived([{ id: STYLOS_ID, name: 'Stylos' }, ...projects])
  const enabled = (condition: boolean) => condition ? 'default' as const : 'disabled' as const
  const status = $derived.by(() => {
    const record = editor.source.record
    if (!record) return 'Built from the repository’s tokens'
    const saved = `Saved ${new Date(record.updatedAt).toLocaleString()}`
    return `${saved} · ${store.lasting ? store.label : 'Kept until this page closes'}`
  })
</script>

<section class="project-bar" aria-label="Project" data-overlay-host>
  {#key options.map(item => item.id + item.name).join()}
    <Select size="small" labelText="Project" hasLabel={false} accessibleName="Project" maxHeight="320px" state={enabled(!busy)}
      bind:value={() => current, id => { if (id !== current) onSwitch(id) }} inputText={options.find(item => item.id === current)?.name ?? ''}>
      {#each options as item (item.id)}<DropdownItemDefault value={item.id} labelText={item.name} />{/each}
    </Select>
  {/key}
  <span class="project-status">{status}</span>
  {#if editor.source.record}
    <span title="Save the draft as a new revision of this project">
      <Button size="small" labelText={`Save · ${editor.editedCount}`} state={enabled(!busy && editor.changes.length > 0)} onclick={onSave} />
    </span>
  {/if}
  <span title="Keep a copy of what is open as a new project">
    <Button variant="outline" tone="base" size="small" labelText="Duplicate" state={enabled(!busy)} onclick={onDuplicate} />
  </span>
  {#if editor.source.record}
    <Button variant="ghost" tone="base" size="small" labelText="Delete" state={enabled(!busy)} onclick={onRemove} />
  {/if}
</section>
