<script lang="ts">
  // Choose a palette step for one role in one theme: a hue, then a step of it.
  import { DropdownItemDefault, Select } from '@stylos/ui'
  import { wcagContrast } from './huetone/shared/color'
  import { lastSegment } from './project.mjs'
  import type { Editor } from './editor.svelte'

  let { editor, theme, value, label, onChange }: {
    editor: Editor; theme: string; value: string; label: string; onChange: (ref: string) => void
  } = $props()
  // A role that follows another role or keeps its own value has no step yet.
  const path = $derived(value)
  const hue = $derived(editor.groupOf(path) ?? editor.project.palette.groups[0].id)
  const paths = $derived(editor.membersOf(hue))

  // A new hue keeps the step where it can, so changing hue keeps the tone.
  function chooseHue(next: string) {
    const step = lastSegment(path)
    const ramp = editor.membersOf(next)
    const nearest = [...ramp].sort((a, b) => Math.abs(Number(lastSegment(a)) - Number(step)) - Math.abs(Number(lastSegment(b)) - Number(step)))[0]
    onChange(ramp.find(item => lastSegment(item) === step) ?? nearest)
  }
  const ink = (color: string) => wcagContrast(color, '#ffffff') > wcagContrast(color, '#000000') ? '#ffffff' : '#000000'
</script>

<div class="step-picker">
  {#key editor.hues.join()}
    <Select size="small" labelText={`${label} hue`} hasLabel={false} accessibleName={`${label} hue`}
      bind:value={() => hue, chooseHue} inputText={hue} maxHeight="280px">
      {#each editor.hues as item (item)}<DropdownItemDefault value={item} labelText={item} />{/each}
    </Select>
  {/key}
  <div class="step-swatches" role="group" aria-label={`${label} step`}>
    {#each paths as item (item)}
      {@const color = editor.colorOf(item, theme)}
      {@const preview = editor.previewColor(color, item)}
      <button type="button" class="swatch" class:selected={item === path} style:background-color={preview} style:color={ink(preview)}
        aria-label={`${item}, ${color}`} aria-pressed={item === path} title={`${item} · ${color}`}
        onclick={() => onChange(item)}><span>{lastSegment(item)}</span></button>
    {/each}
  </div>
</div>
