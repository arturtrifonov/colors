<script lang="ts">
  // Which project is open, its saved state, and what is done to it as a whole.
  // Every project is reached from the Projects window (PLAN.md §5).
  import { Button, Icon, Link } from '@stylos/ui'
  import type { Editor } from './editor.svelte'

  let { editor, busy, onProjects, onHistory, onSave, onPublish }: {
    editor: Editor; busy: boolean; onProjects: () => void; onHistory: () => void; onSave: () => void; onPublish: () => void
  } = $props()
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

<section class="project-bar" aria-label="Project">
  <span title="Open, create, import, rename and remove projects">
    <Button variant="outline" tone="base" size="small" labelText={`${editor.source.name}${remote ? ' · server' : ''}`} hasLeadingIcon onclick={onProjects}>
      {#snippet leadingIcon()}<Icon name="folder_open" />{/snippet}
    </Button>
  </span>
  <span class="project-status">{status}{#if remote && record?.published && place?.address}{' · '}<Link size="small" tone="base" href={place.address(record.id)} labelText="Published address" />{/if}</span>
  {#if record}
    <span title="Save the draft as a new revision of this project">
      <Button size="small" labelText={`Save · ${editor.editedCount}`} state={enabled(!busy && editor.changes.length > 0)} onclick={onSave} />
    </span>
    <span title="Compare the draft with a saved revision, or restore one">
      <Button variant="outline" tone="base" size="small" labelText="History" state={enabled(!busy)} onclick={onHistory} />
    </span>
  {/if}
  {#if remote}
    <span title={editor.changes.length ? 'Save before publishing: the saved revision is what is published' : 'Serve the saved revision at this project’s public address'}>
      <Button variant="outline" tone="base" size="small" labelText="Publish" state={enabled(!busy && publishable)} onclick={onPublish} />
    </span>
  {/if}
</section>
