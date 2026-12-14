<script lang="ts">
  import { Button, Tag } from '@stylos/ui'
  import { wcagContrast } from './huetone/shared/color'
  import { MODES } from './model.mjs'
  import StepPicker from './StepPicker.svelte'
  import type { Editor, RoleItem } from './editor.svelte'

  let { editor, role, comparePath }: { editor: Editor; role: RoleItem; comparePath: string } = $props()
  const edited = $derived(editor.roleEdited(role.path))
  const isText = $derived(role.path.startsWith('text/'))

  function contrast(mode: 'light' | 'dark') {
    const color = editor.resolve(role.path, mode)
    const ground = editor.resolve(comparePath, mode)
    return isText && color.alpha === 1 && ground.alpha === 1 ? wcagContrast(color.hex, ground.hex) : null
  }
</script>

<aside class="inspector role-inspector" aria-label="Selected role">
  <div class="panel-heading">
    <h2 class="stylos-heading-h6"><code>{role.path}</code></h2>
    {#if edited}<Tag size="extra small" tone="primary" textCase="original" labelText="reassigned" />{/if}
  </div>
  {#each MODES as mode (mode)}
    {@const color = editor.resolve(role.path, mode)}
    {@const ref = color.palette ?? ''}
    {@const ratio = contrast(mode)}
    <section class="binding" aria-label={`${mode} binding`}>
      <div class="binding-heading">
        <h3>{mode === 'light' ? 'Light' : 'Dark'}</h3>
        <span class="binding-value"><span class="role-dot" style:background={editor.previewColor(color.hex, color.palette)}></span>{ref} · {color.hex}{color.alpha !== 1 ? ` · ${Math.round(color.alpha * 100)}%` : ''}</span>
        {#if ratio !== null}<span class="contrast-ratio" title={`WCAG contrast against ${comparePath}; a ratio alone does not assess a component`}>{ratio.toFixed(2)}:1</span>{/if}
      </div>
      <StepPicker {editor} theme={mode} value={ref} label={`${role.path} ${mode}`} onChange={next => editor.assignRole(role.path, mode, next)} />
    </section>
  {/each}
  <div class="binding-actions">
    <Button variant="outline" tone="base" size="small" labelText="Open step in palette" onclick={() => editor.openStep(editor.resolve(role.path).palette ?? editor.selected)} />
    <Button variant="outline" tone="base" size="small" labelText="Revert role" state={edited ? 'default' : 'disabled'} onclick={() => editor.revertRole(role.path)} />
  </div>
</aside>
