<script lang="ts">
  // Which project is open, and what can be done to it as a whole. The list of
  // projects proper is step 5 of PLAN.md §4.4; this is the least that lets
  // several projects be kept, switched, and — signed in — kept on the server.
  import { Button, DropdownItemDefault, Link, Select } from '@stylos/ui'
  import type { Editor } from './editor.svelte'
  import type { ProjectSummary } from './storage.mjs'
  import { STYLOS_ID } from './source.mjs'

  let { editor, projects, serverProjects, signedIn, busy, current, onSwitch, onSave, onPublish, onDuplicate, onCopyToServer, onRemove }: {
    editor: Editor; projects: ProjectSummary[]; serverProjects: ProjectSummary[]; signedIn: boolean; busy: boolean; current: string
    onSwitch: (key: string) => void; onSave: () => void; onPublish: () => void; onDuplicate: () => void; onCopyToServer: () => void; onRemove: () => void
  } = $props()
  const options = $derived([
    { key: STYLOS_ID, name: 'Stylos' },
    ...projects.map(item => ({ key: item.id, name: item.name })),
    ...serverProjects.map(item => ({ key: `server:${item.id}`, name: `${item.name} · server` })),
  ])
  const record = $derived(editor.source.record)
  const place = $derived(editor.source.store)
  const remote = $derived(place?.kind === 'server')
  const enabled = (condition: boolean) => condition ? 'default' as const : 'disabled' as const
  const status = $derived.by(() => {
    if (!record || !place) return 'Built from the repository’s tokens'
    const saved = record.updatedAt ? `Saved ${new Date(record.updatedAt).toLocaleString()}` : 'Not saved yet'
    const published = remote ? record.published ? record.published.revision === record.revision ? ' · Published' : ' · An earlier revision is published' : ' · Not published' : ''
    return `${saved} · ${place.lasting ? place.label : 'Kept until this page closes'}${published}`
  })
  const publishable = $derived(Boolean(remote && record && record.published?.revision !== record.revision && editor.changes.length === 0))
</script>

<section class="project-bar" aria-label="Project" data-overlay-host>
  {#key options.map(item => item.key + item.name).join()}
    <Select size="small" labelText="Project" hasLabel={false} accessibleName="Project" maxHeight="320px" state={enabled(!busy)}
      bind:value={() => current, key => { if (key !== current) onSwitch(key) }} inputText={options.find(item => item.key === current)?.name ?? ''}>
      {#each options as item (item.key)}<DropdownItemDefault value={item.key} labelText={item.name} />{/each}
    </Select>
  {/key}
  <span class="project-status">{status}{#if remote && record?.published && place?.address}{' · '}<Link size="small" tone="base" href={place.address(record.id)} labelText="Published address" />{/if}</span>
  {#if record}
    <span title="Save the draft as a new revision of this project">
      <Button size="small" labelText={`Save · ${editor.editedCount}`} state={enabled(!busy && editor.changes.length > 0)} onclick={onSave} />
    </span>
  {/if}
  {#if remote}
    <span title={editor.changes.length ? 'Save before publishing: the saved revision is what is published' : 'Serve the saved revision at this project’s public address'}>
      <Button variant="outline" tone="base" size="small" labelText="Publish" state={enabled(!busy && publishable)} onclick={onPublish} />
    </span>
  {/if}
  {#if record && !remote && signedIn}
    <span title="Keep a copy of this project on the server, with its revision and draft">
      <Button variant="outline" tone="base" size="small" labelText="Copy to server" state={enabled(!busy)} onclick={onCopyToServer} />
    </span>
  {/if}
  <span title="Keep a copy of what is open as a new project">
    <Button variant="outline" tone="base" size="small" labelText="Duplicate" state={enabled(!busy)} onclick={onDuplicate} />
  </span>
  {#if record}
    <Button variant="ghost" tone="base" size="small" labelText="Delete" state={enabled(!busy)} onclick={onRemove} />
  {/if}
</section>
