<script lang="ts">
  // The Colors signature: three swatches cut from the curved capital of the
  // Stylos pillar, then the name. The mark takes the text-primary colour, so
  // it follows the light and dark chrome.
  import mark from './assets/colors-mark.svg'

  let { onclick, accessibleName = 'Colors' }: { onclick?: () => void; accessibleName?: string } = $props()
</script>

{#if onclick}
  <button type="button" class="colors-signature" aria-label={accessibleName} title={accessibleName} {onclick}>
    <span class="colors-mark" style:--mark={`url("${mark}")`} aria-hidden="true"></span><span aria-hidden="true">Colors</span>
  </button>
{:else}
  <span class="colors-signature" role="img" aria-label="Colors">
    <span class="colors-mark" style:--mark={`url("${mark}")`} aria-hidden="true"></span><span aria-hidden="true">Colors</span>
  </span>
{/if}
