<script lang="ts">
  // The selected role: per theme what it is bound to — a palette step, another
  // role or its own value — and, outside Stylos, its preview kind. A Stylos
  // draft records palette steps only, so its roles keep the step picker alone.
  import { Button, DropdownItemDefault, InputText, Select, Switcher, SwitcherItem, Tag } from '@stylos/ui'
  import { wcagContrast } from './huetone/shared/color'
  import StepPicker from './StepPicker.svelte'
  import type { Editor, RoleItem } from './editor.svelte'
  import { KINDS, KIND_LABELS } from './project.mjs'
  import type { RoleKind } from './project.mjs'

  let { editor, role, comparePath }: { editor: Editor; role: RoleItem; comparePath: string } = $props()
  type Mode = 'palette' | 'role' | 'value'
  const NONE = 'none'
  const HEX = /^#[0-9a-f]{6}$/i
  const edited = $derived(editor.roleEdited(role.path))
  const general = $derived(!editor.isStylos)
  const kind = $derived(editor.kindOf(role.path))
  const isText = $derived(kind === 'text')
  const description = $derived(editor.descriptionOf(role.path))
  const others = $derived(editor.roles.filter(item => item.path !== role.path).map(item => item.path))
  // A mode chosen but not yet bound, and text typed but not yet a colour, by
  // theme. Each holds only while the binding is the one it was set against:
  // an undo, a revert or any edit elsewhere puts the inspector back on what
  // the role is bound to. The view keys the inspector by role.
  let chosen = $state<Record<string, { mode: Mode; against: string }>>({})
  let typed = $state<Record<string, { text: string; against: string }>>({})
  const current = (theme: string) => JSON.stringify(editor.bindingOf(role.path, theme))
  const typedText = (theme: string) => typed[theme]?.against === current(theme) ? typed[theme].text : null

  function modeOf(theme: string): Mode {
    if (chosen[theme]?.against === current(theme)) return chosen[theme].mode
    const binding = editor.bindingOf(role.path, theme)
    return binding && 'role' in binding ? 'role' : binding && 'value' in binding ? 'value' : 'palette'
  }
  function contrast(mode: string) {
    const color = editor.resolve(role.path, mode)
    if (!editor.hasRole(comparePath)) return null
    const ground = editor.resolve(comparePath, mode)
    return isText && color.alpha === 1 && ground.alpha === 1 ? wcagContrast(color.hex, ground.hex) : null
  }
  const asHex = (text: string) => text.trim().startsWith('#') ? text.trim() : `#${text.trim()}`
  function setValue(theme: string, text: string) {
    const hex = asHex(text)
    if (HEX.test(hex)) { editor.bindRoleTo(role.path, theme, { value: hex.toLowerCase() }); return }
    typed = { ...typed, [theme]: { text, against: current(theme) } }
  }
  const kindLabel = (value: string) => value === NONE ? 'No kind' : KIND_LABELS[value as RoleKind] ?? value
</script>

<aside class="inspector role-inspector" aria-label="Selected role">
  <div class="panel-heading">
    <h2 class="stylos-heading-h6"><code>{role.path}</code></h2>
    {#if edited}<Tag size="extra small" tone="primary" textCase="original" labelText="edited" />{/if}
  </div>
  {#if description || general}
    <div class="role-about">
      {#if description}<p>{description}</p>{/if}
      {#if general}
        <Select size="small" labelText="Preview kind" inputText={kindLabel(kind ?? NONE)}
          bind:value={() => kind ?? NONE, next => editor.setKind(role.path, next === NONE ? null : next as RoleKind)}>
          {#each [NONE, ...KINDS] as option (option)}<DropdownItemDefault value={option} labelText={kindLabel(option)} />{/each}
        </Select>
      {/if}
    </div>
  {/if}
  {#each editor.themes as theme (theme.id)}
    {@const mode = theme.id}
    {@const color = editor.resolve(role.path, mode)}
    {@const binding = editor.bindingOf(role.path, mode)}
    {@const ref = color.palette ?? ''}
    {@const ratio = contrast(mode)}
    {@const how = modeOf(mode)}
    <section class="binding" aria-label={`${theme.name} binding`}>
      <div class="binding-heading">
        <h3>{theme.name}</h3>
        <span class="binding-value"><span class="role-dot" style:background={editor.previewColor(color.hex, color.palette)}></span>{binding && 'role' in binding ? `follows ${binding.role} · ` : binding && 'value' in binding ? 'own value · ' : `${ref} · `}{color.hex}{color.alpha !== 1 ? ` · ${Math.round(color.alpha * 100)}%` : ''}</span>
        {#if ratio !== null}<span class="contrast-ratio" title={`WCAG contrast against ${comparePath}; a ratio alone does not assess a component`}>{ratio.toFixed(2)}:1</span>{/if}
      </div>
      {#if general}
        <Switcher size="extra small" accessibleName={`${theme.name}: bind to`} bind:value={() => how, next => { chosen = { ...chosen, [mode]: { mode: next as Mode, against: current(mode) } } }}>
          <SwitcherItem value="palette" labelText="Palette step" />
          <SwitcherItem value="role" labelText="Another role" />
          <SwitcherItem value="value" labelText="Own value" />
        </Switcher>
      {/if}
      {#if how === 'palette'}
        <StepPicker {editor} theme={mode} value={ref} label={`${role.path} ${theme.name}`} onChange={next => editor.bindRoleTo(role.path, mode, { palette: next })} />
      {:else if how === 'role'}
        <Select size="small" labelText="Follows" hasLabel={false} accessibleName={`${role.path} ${theme.name} follows`} maxHeight="320px"
          hasPlaceholder placeholderText="Choose a role" inputText={binding && 'role' in binding ? binding.role : ''}
          bind:value={() => binding && 'role' in binding ? binding.role : '', next => editor.bindRoleTo(role.path, mode, { role: next })}>
          {#each others as path (path)}<DropdownItemDefault value={path} labelText={path} />{/each}
        </Select>
      {:else}
        <InputText size="small" labelText="Value" hasLabel={false} accessibleName={`${role.path} ${theme.name} value`} hasPlaceholder placeholderText="#rrggbb"
          validation={typedText(mode) !== null ? 'error' : 'off'}
          bind:value={() => typedText(mode) ?? (binding && 'value' in binding ? binding.value : color.hex), text => setValue(mode, text)} />
      {/if}
    </section>
  {/each}
  <div class="binding-actions">
    <Button variant="outline" tone="base" size="small" labelText="Open step in palette" state={editor.resolve(role.path).palette ? 'default' : 'disabled'}
      onclick={() => editor.openStep(editor.resolve(role.path).palette ?? editor.selected)} />
    <Button variant="outline" tone="base" size="small" labelText="Revert role" state={edited ? 'default' : 'disabled'} onclick={() => editor.revertRole(role.path)} />
    {#if general}<Button variant="ghost" tone="danger" size="small" labelText="Delete role" onclick={() => editor.removeRole(role.path)} />{/if}
  </div>
</aside>
