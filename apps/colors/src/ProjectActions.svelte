<script lang="ts">
  // What is done to the open project as a whole: keep its draft as a file,
  // save it as a revision, browse its revisions, publish it. It sits on the
  // Changes tab, where Review changes leads.
  import { Button, Icon, Link } from '@stylos/ui'
  import { download } from './editor.svelte'
  import type { Editor } from './editor.svelte'

  let { editor, busy, onHistory, onSave, onPublish }: {
    editor: Editor; busy: boolean; onHistory: () => void; onSave: () => void; onPublish: () => void
  } = $props()
  const record = $derived(editor.source.record)
  const place = $derived(editor.source.store)
  const remote = $derived(place?.kind === 'server')
  const enabled = (condition: boolean) => condition ? 'default' as const : 'disabled' as const
  const publishable = $derived(Boolean(remote && record && record.published?.revision !== record.revision && editor.changes.length === 0))
  const publication = $derived(!remote || !record ? '' : record.published ? record.published.revision === record.revision ? 'Published' : 'An earlier revision is published' : 'Not published')
</script>

<section class="project-actions" aria-label="Project actions">
  {#if publication}
    <span class="project-status">{publication}{#if record?.published && place?.address}{' · '}<Link size="small" tone="base" href={place.address(record.id)} labelText="Published address" />{/if}</span>
  {/if}
  <span title={editor.isStylos ? 'Download the draft: original values and every edit, for the Stylos repository' : 'Download the whole project with every edit'}>
    <Button variant="ghost" tone="base" size="small" labelText={editor.isStylos ? 'Download draft' : 'Download'} hasLeadingIcon state={enabled(!editor.isStylos || editor.editedCount > 0)}
      onclick={() => { const file = editor.draftFile(); download(file.name, file.content) }}>
      {#snippet leadingIcon()}<Icon name="download" />{/snippet}
    </Button>
  </span>
  {#if record}
    <span title="Compare the draft with a saved revision, or restore one">
      <Button variant="ghost" tone="base" size="small" labelText="History" hasLeadingIcon state={enabled(!busy)} onclick={onHistory}>
        {#snippet leadingIcon()}<Icon name="history" />{/snippet}
      </Button>
    </span>
  {/if}
  {#if remote}
    <span title={editor.changes.length ? 'Save before publishing: the saved revision is what is published' : 'Serve the saved revision at this project’s public address'}>
      <Button variant="outline" tone="base" size="small" labelText="Publish" state={enabled(!busy && publishable)} onclick={onPublish} />
    </span>
  {/if}
  {#if record}
    <span title="Save the draft as a new revision of this project">
      <Button size="small" labelText={editor.editedCount ? `Save revision (${editor.editedCount})` : 'Save revision'} state={enabled(!busy && editor.changes.length > 0)} onclick={onSave} />
    </span>
  {/if}
</section>
