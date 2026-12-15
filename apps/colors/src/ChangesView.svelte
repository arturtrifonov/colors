<script lang="ts">
  import { Accordion, Button, TableCellHeading, TableCellText, TableRowBody, TableRowHead, TextArea } from '@stylos/ui'
  import { hueFamilies } from './project.mjs'
  import type { Binding, Change } from './project.mjs'
  import type { Editor } from './editor.svelte'

  let { editor }: { editor: Editor } = $props()
  type ColorChange = Extract<Change, { type: 'color' }>
  type RoleChange = Extract<Change, { type: 'role' }>
  type RuleChange = Extract<Change, { type: 'rule' }>
  type PropertyChange = Extract<Change, { type: 'property' }>
  // Compared with a saved revision, the view shows that difference instead of
  // the draft's, and offers no reverts: Restore is the one edit it makes.
  const reference = $derived(editor.reference)
  const list = $derived(editor.comparison ?? editor.changes)
  const before = $derived(reference?.project ?? editor.base)
  const colors = $derived(list.filter((change): change is ColorChange => change.type === 'color'))
  const roles = $derived(list.filter((change): change is RoleChange => change.type === 'role'))
  const rules = $derived(list.filter((change): change is RuleChange => change.type === 'rule'))
  const properties = $derived(list.filter((change): change is PropertyChange => change.type === 'property' && !(change.of === 'group' && change.property === 'members')))
  const themeLabel = (key: string) => key === '*' ? 'All themes' : editor.themeName(key)
  const anyTheme = (key: string) => key === '*' ? editor.themes[0].id : key
  const binding = (value: Binding | null) => !value ? 'None' : 'palette' in value ? value.palette : 'role' in value ? `follows ${value.role}` : value.value
  // A theme without its own binding or target follows the shared `*` one.
  const roleSide = (change: RoleChange, side: Binding | null, project: typeof editor.base) => side ? binding(side)
    : change.theme !== '*' && project.roles[change.path]?.bindings['*'] ? `${binding(project.roles[change.path].bindings['*'])} · all themes` : 'None'
  const ruleSide = (change: RuleChange, side: string | null, project: typeof editor.base) => side
    ?? (change.theme !== '*' ? hueFamilies(project).find(rule => rule.id === change.rule)?.lines[change.template]?.['*'] : undefined)?.concat(' · all themes')
    ?? 'None'
  const value = (item: unknown) => item === null || item === undefined ? 'None' : typeof item === 'string' || typeof item === 'number' ? String(item) : JSON.stringify(item)
  const json = $derived(editor.draftFile().content)
</script>

<section class="changes-panel">
  <div class="panel-heading">
    {#if reference}
      <h2 class="stylos-heading-h5">The draft against {reference.label}</h2>
      <div class="changes-actions">
        <Button variant="outline" tone="base" size="small" labelText="Restore this revision" onclick={() => editor.restore(reference.project, reference.label)} />
        <Button variant="ghost" tone="base" size="small" labelText="Back to draft changes" onclick={() => { editor.reference = null }} />
      </div>
    {:else}
      <h2 class="stylos-heading-h5">Draft changes</h2>
      <Button variant="outline" tone="base" size="small" labelText="Reset draft" state={editor.editedCount || editor.recovery ? 'default' : 'disabled'} onclick={editor.reset} />
    {/if}
  </div>
  {#if list.length}
    {#if colors.length}
      <div class="changes-scroll">
        <table>
          <caption>Palette values</caption>
          <thead><TableRowHead size="small"><TableCellHeading cellText="Color" /><TableCellHeading cellText="Theme" /><TableCellHeading cellText={reference ? 'Revision' : 'Source'} /><TableCellHeading cellText="Draft" /><th><span class="sr-only">Actions</span></th></TableRowHead></thead>
          <tbody>
            {#each colors as change (`${change.path}:${change.key}`)}
              <TableRowBody size="small">
                <TableCellText cellText={change.path} /><TableCellText cellText={themeLabel(change.key)} />
                <TableCellText cellText={change.before ?? 'New color'} hasIcon>{#snippet icon()}<span class="role-dot" style:background={editor.previewColor(change.before ?? 'transparent')}></span>{/snippet}</TableCellText>
                <TableCellText cellText={change.after ?? 'Removed'} hasIcon>{#snippet icon()}<span class="role-dot" style:background={editor.previewColor(change.after ?? 'transparent')}></span>{/snippet}</TableCellText>
                <td class="action-cell">{#if change.after && !reference}<Button variant="ghost" tone="base" size="extra small" labelText="Revert" onclick={() => editor.revert(change.path, anyTheme(change.key))} />{/if}</td>
              </TableRowBody>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
    {#if roles.length}
      <div class="changes-scroll">
        <table>
          <caption>Role bindings</caption>
          <thead><TableRowHead size="small"><TableCellHeading cellText="Role" /><TableCellHeading cellText="Theme" /><TableCellHeading cellText={reference ? 'Revision' : 'Source'} /><TableCellHeading cellText="Draft" /><th><span class="sr-only">Actions</span></th></TableRowHead></thead>
          <tbody>
            {#each roles as change (`${change.path}:${change.theme}`)}
              <TableRowBody size="small">
                <TableCellText cellText={change.path} /><TableCellText cellText={themeLabel(change.theme)} /><TableCellText cellText={roleSide(change, change.before, before)} /><TableCellText cellText={roleSide(change, change.after, editor.project)} />
                <td class="action-cell">{#if !reference}<Button variant="ghost" tone="base" size="extra small" labelText="Revert" onclick={() => editor.revertRole(change.path, change.theme)} />{/if}</td>
              </TableRowBody>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
    {#if rules.length}
      <div class="changes-scroll">
        <table>
          <caption>{editor.isStylos ? 'Special scale' : 'Hue families'}</caption>
          <thead><TableRowHead size="small"><TableCellHeading cellText="Role" /><TableCellHeading cellText="Theme" /><TableCellHeading cellText={reference ? 'Revision' : 'Source'} /><TableCellHeading cellText="Draft" /><th><span class="sr-only">Actions</span></th></TableRowHead></thead>
          <tbody>
            {#each rules as change (`${change.rule}:${change.template}:${change.theme}`)}
              <TableRowBody size="small">
                <TableCellText cellText={change.template} /><TableCellText cellText={themeLabel(change.theme)} /><TableCellText cellText={ruleSide(change, change.before, before)} /><TableCellText cellText={ruleSide(change, change.after, editor.project)} />
                <td class="action-cell">{#if !reference}<Button variant="ghost" tone="base" size="extra small" labelText="Revert" onclick={() => editor.revertScale(change.rule, change.template, change.theme)} />{/if}</td>
              </TableRowBody>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
    {#if properties.length}
      <div class="changes-scroll">
        <table>
          <caption>Other changes</caption>
          <thead><TableRowHead size="small"><TableCellHeading cellText="Item" /><TableCellHeading cellText="Property" /><TableCellHeading cellText={reference ? 'Revision' : 'Source'} /><TableCellHeading cellText="Draft" /></TableRowHead></thead>
          <tbody>
            {#each properties as change (`${change.of}:${change.id}:${change.property}`)}
              <TableRowBody size="small">
                <TableCellText cellText={`${change.of} ${change.id}`.trim()} /><TableCellText cellText={change.property} /><TableCellText cellText={value(change.before)} /><TableCellText cellText={value(change.after)} />
              </TableRowBody>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {:else}
    {#if reference}<div class="empty-state"><h3>The draft is the same as {reference.label}.</h3></div>
    {:else}<div class="empty-state"><h3>The source is unchanged.</h3><p>Edit a swatch, move a point on a graph or reassign a role to start a draft.</p></div>{/if}
  {/if}
  <p class="section-note">{editor.coordinateCount > 0 ? `${editor.coordinateCount} LCH graph points are preserved in this draft. ` : ''}{editor.isStylos
    ? 'Download draft keeps original values and collects edits from every theme. Canonical tokens are updated separately.'
    : 'Download saves the whole project with every edit as a file.'}</p>
  <div class="export-data">
    <Accordion size="small" labelText="Draft file (JSON)">
      <TextArea size="small" hasLabel={false} accessibleName="Draft JSON" state="read only" value={json} />
    </Accordion>
  </div>
</section>
