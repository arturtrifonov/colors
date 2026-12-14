<script lang="ts">
  // The saved revisions of the open project (PLAN.md §5), newest first. One is
  // compared with the draft in Changes, or restored as the draft: history is
  // never rewritten, and Save records a restored revision as a new one.
  import { Button, Loader, Modal, Tag } from '@stylos/ui'
  import type { ProjectRecord, ProjectStore, RevisionSummary } from './storage.mjs'
  import type { Project } from './project.mjs'

  let { store, record, onClose, onCompare, onRestore }: {
    store: ProjectStore; record: ProjectRecord; onClose: () => void
    onCompare: (project: Project, label: string) => void; onRestore: (project: Project, label: string) => void
  } = $props()
  let isOpen = $state(true)
  let revisions = $state<RevisionSummary[] | null>(null)
  let problem = $state('')
  let busy = $state(false)
  $effect(() => {
    let active = true
    store.history(record.id).then(list => { if (active) revisions = list })
      .catch(error => { if (active) problem = (error as Error).message })
    return () => { active = false }
  })
  const label = (item: RevisionSummary) => `revision ${item.sequence}`
  const close = () => { isOpen = false; onClose() }
  async function take(item: RevisionSummary, then: (project: Project, label: string) => void) {
    busy = true
    try {
      const project = await store.revision(record.id, item.revision)
      close()
      then(project, label(item))
    } catch (error) { problem = (error as Error).message }
    finally { busy = false }
  }
</script>

<Modal size="small" width="min(760px, 100%)" headingText={`History of ${record.name}`} bind:isOpen closeAccessibleName="Close history" onclose={onClose}
  hasPrimaryButton={false} secondaryButtonText="Close" onsecondaryclick={close}>
  <div class="projects-window">
    <p class="import-note">Compare shows how the draft differs from a revision in Changes. Restore makes a revision the draft: Save keeps it as a new revision, Undo brings the draft back.{store.kind === 'browser' ? ' This browser keeps the last 50 revisions.' : ''}</p>
    {#if problem}<p class="import-note projects-problem">{problem}</p>{/if}
    {#if revisions === null && !problem}
      <Loader />
    {:else if revisions}
      <table class="import-table projects-table">
        <thead><tr><th scope="col">Revision</th><th scope="col">Saved</th><th scope="col">Name</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {#each revisions as item (item.revision)}
            <tr class:current={item.revision === record.revision}>
              <th scope="row">{item.sequence}{#if item.revision === record.revision}{' '}<Tag size="extra small" tone="primary" textCase="original" labelText="last saved" />{/if}</th>
              <td>{new Date(item.updatedAt).toLocaleString()}</td>
              <td>{item.name}</td>
              <td class="projects-actions">
                <Button variant="outline" tone="base" size="extra small" labelText="Compare" state={busy ? 'disabled' : 'default'} onclick={() => take(item, onCompare)} />
                <Button variant="ghost" tone="base" size="extra small" labelText="Restore" state={busy ? 'disabled' : 'default'} onclick={() => take(item, onRestore)} />
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
</Modal>
