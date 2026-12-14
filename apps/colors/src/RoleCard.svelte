<script lang="ts">
  import { wcagContrast } from './huetone/shared/color'
  import { ROLE_STATES } from './role-groups.mjs'
  import type { Editor, RoleItem } from './editor.svelte'

  let { editor, role, comparePath, swatches, selected = false, onSelect }: {
    editor: Editor; role: RoleItem; comparePath: string; swatches: boolean; selected?: boolean; onSelect: () => void
  } = $props()
  const theme = $derived(editor.theme)
  const color = $derived(editor.resolve(role.path, theme))
  const ground = $derived(editor.hasRole(comparePath) ? editor.resolve(comparePath, theme) : null)
  const target = $derived(color.palette ?? color.hex)
  const area = $derived(editor.isStylos ? role.path.split('/')[0] : editor.kindOf(role.path) ?? 'surface')
  const surface = $derived(area === 'surface')
  const sampleInk = $derived(surface && role.path.endsWith('/disabled') ? editor.samples.disabled : surface && role.path.startsWith('surface/bold/') ? editor.samples.inverted : editor.samples.ink)
  const source = $derived(color.palette ? editor.baseColorOf(color.palette, theme) : null)
  const changed = $derived(!source || color.hex !== source)
  const original = $derived(editor.resolveBase(role.path, theme))
  const rebound = $derived(!original || original.palette !== color.palette)
  const ratio = $derived(area === 'text' && ground && color.alpha === 1 && ground.alpha === 1 ? wcagContrast(color.hex, ground.hex) : null)
</script>

<button type="button" class="role-card" class:changed={changed || rebound} class:selected aria-pressed={selected}
  style:--preview={editor.roleCss(role.path)} style:--preview-bg={editor.roleCss(comparePath)}
  style:--sample-fill={editor.roleCss(editor.samples.fill, editor.theme, '#ffffff')} style:--sample-ink={editor.roleCss(sampleInk, editor.theme, '#000000')}
  style:grid-column={surface ? ROLE_STATES.indexOf(role.path.split('/').at(-1)!) + 2 : undefined}
  onclick={onSelect} title={`${target} · ${role.path}`}>
  <div aria-hidden="true" class="role-preview {swatches ? 'swatch-preview' : `${area}-preview`}">
    {#if !swatches}
      {#if area === 'text'}<span class="sample-text">Aa <small>The quick brown fox</small></span>
      {:else}<span class="sample-tile">{surface ? 'Button' : 'Aa'}</span>{/if}
    {/if}
  </div>
  <div class="role-card-info">
    <code>{role.path}</code>
    <span>{target}{color.alpha !== 1 ? ` · ${Math.round(color.alpha * 100)}%` : ''}</span>
    <div>
      <span class="role-dot" style:background={editor.roleCss(role.path)}></span><span>{color.hex}</span>
      {#if ratio !== null}<span class="contrast-ratio" title={`WCAG contrast against ${comparePath}; a ratio alone does not assess a component`}>{ratio.toFixed(2)}:1</span>{/if}
      {#if rebound}<span class="mark">reassigned</span>{:else if changed}<span class="mark">edited</span>{/if}
    </div>
  </div>
</button>
