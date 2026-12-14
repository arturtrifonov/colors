<script lang="ts">
  // The authored special scale (FND-COLOR-14): one step per role and theme,
  // taken by every hue at once.
  import { ButtonIcon, DropdownItemDefault, Icon, Select } from '@stylos/ui'
  import { HUE, lastSegment, ruleHues } from './project.mjs'
  import { roleLabel } from './role-groups.mjs'
  import type { Editor } from './editor.svelte'

  let { editor }: { editor: Editor } = $props()
  const scale = $derived(editor.scale!)
  const templates = $derived(Object.keys(scale.lines))
  const hues = $derived(ruleHues(editor.project, scale))
  const steps = $derived(editor.membersOf(hues[0]).map(lastSegment))
  const name = (template: string) => roleLabel(template.replace(`special/${HUE}`, '').replace(HUE, '').replace(/\/{2,}/g, '/').replace(/^\/|\/$/g, ''))
  const hueOf = (target: string) => target.split('/').slice(0, -1).join('/')
  const stepOf = (target: string) => lastSegment(target)
  const assign = (template: string, mode: string, hue: string, step: string) => editor.assignScale(template, mode, `${hue}/${step}`)
  function sample(template: string, hue: string) {
    const path = template.replace(HUE, hue)
    return { css: editor.roleCss(path), ...editor.resolve(path) }
  }
</script>

<section class="scale-panel" aria-label={editor.isStylos ? 'Special scale' : 'Hue families'}>
  <div class="panel-heading">
    <h2 class="stylos-heading-h5">{editor.isStylos ? 'Special scale' : 'Hue families'}</h2>
    <span class="muted">One step per role and theme; every hue follows it.</span>
  </div>
  <div class="scale-scroll">
    <table class="scale-table">
      <thead><tr><th scope="col">Role</th>{#each editor.themes as theme (theme.id)}<th scope="col">{theme.name} step</th>{/each}<th scope="col">Every hue · {editor.themeName(editor.theme)}</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>
        {#each templates as template (template)}
          {@const edited = editor.scaleEdited(template)}
          <tr class:edited>
            <th scope="row">{name(template)}</th>
            {#each editor.themes as theme (theme.id)}
              {@const mode = theme.id}
              {@const ref = editor.scaleTarget(template, mode)}
              <td>
                <div class="scale-step">
                  {#if !ref.includes(HUE)}
                    {#key editor.hues.join()}
                      <Select size="extra small" hasLabel={false} accessibleName={`${name(template)} ${mode} hue`} maxHeight="280px" inputText={hueOf(ref)}
                        bind:value={() => hueOf(ref), hue => assign(template, mode, hue, stepOf(ref))}>
                        {#each hues as hue (hue)}<DropdownItemDefault value={hue} labelText={hue} />{/each}
                      </Select>
                    {/key}
                  {/if}
                  {#key steps.join()}
                    <Select size="extra small" hasLabel={false} accessibleName={`${name(template)} ${mode} step`} maxHeight="280px" inputText={stepOf(ref)}
                      bind:value={() => stepOf(ref), step => assign(template, mode, hueOf(ref), step)}>
                      {#each steps as step (step)}<DropdownItemDefault value={step} labelText={step} />{/each}
                    </Select>
                  {/key}
                </div>
              </td>
            {/each}
            <td>
              <div class="scale-hues">
                {#each hues as hue (hue)}
                  {@const color = sample(template, hue)}
                  <span class="scale-hue" style:background={color.css} title={`${hue} · ${color.palette} · ${color.hex}`}></span>
                {/each}
              </div>
            </td>
            <td class="action-cell">
              {#if edited}
                <ButtonIcon variant="ghost" tone="base" size="extra small" accessibleName={`Revert ${name(template)} in every theme`}
                  onclick={() => editor.revertScale(template)}>{#snippet icon()}<Icon name="undo" />{/snippet}</ButtonIcon>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
