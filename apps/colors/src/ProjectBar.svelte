<script lang="ts">
  // Which project is open, where it is kept, and the owner's session. Every
  // project is reached from the Projects window (PLAN.md §5); what is done to
  // the open project as a whole sits in ProjectActions, on the Changes tab.
  import { Button, Icon } from '@stylos/ui'
  import type { Editor } from './editor.svelte'
  import type { Server } from './server.svelte'

  let { editor, server, onProjects, onSignOut }: { editor: Editor; server: Server; onProjects: () => void; onSignOut: () => void } = $props()
  const record = $derived(editor.source.record)
  const place = $derived(editor.source.store)
  const remote = $derived(place?.kind === 'server')
  const status = $derived.by(() => {
    if (!record || !place) return editor.editedCount ? 'Local draft' : 'Built from the repository’s tokens'
    const saved = record.updatedAt ? `Saved ${new Date(record.updatedAt).toLocaleString()}` : 'Not saved yet'
    const published = remote ? record.published ? record.published.revision === record.revision ? ' · Published' : ' · An earlier revision is published' : ' · Not published' : ''
    return `${saved} · ${place.lasting ? place.label : 'Kept until this page closes'}${published}`
  })
</script>

<section class="project-bar" aria-label="Project">
  <span title="Open, create, import, rename and remove projects">
    <Button variant="ghost" tone="base" size="small" labelText={`${editor.source.name}${remote ? ' · server' : ''}`} hasLeadingIcon onclick={onProjects}>
      {#snippet leadingIcon()}<Icon name="folder_open" />{/snippet}
    </Button>
  </span>
  <span class="project-status" title={status}>{status}</span>
  {#if server.available && !server.session}
    <span title="Sign in with Pocket ID to keep projects on the server">
      <Button variant="ghost" tone="base" size="small" labelText="Sign in" hasLeadingIcon onclick={() => { location.assign('./auth/login') }}>
        {#snippet leadingIcon()}<Icon name="login" />{/snippet}
      </Button>
    </span>
  {:else if server.session}
    <span title={server.session.user?.name ? `Signed in as ${server.session.user.name}` : 'Signed in'}>
      <Button variant="ghost" tone="base" size="small" labelText="Sign out" hasLeadingIcon onclick={onSignOut}>
        {#snippet leadingIcon()}<Icon name="logout" />{/snippet}
      </Button>
    </span>
  {/if}
</section>
