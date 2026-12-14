<script lang="ts">
  import { Accordion, Button, DropdownItemDefault, InputSearch, InputText, Modal, Select, Switcher, SwitcherItem } from '@stylos/ui'
  import { KINDS, KIND_LABELS } from './project.mjs'
  import type { RoleKind } from './project.mjs'
  import { roleLabel } from './role-groups.mjs'
  import RoleCard from './RoleCard.svelte'
  import RoleInspector from './RoleInspector.svelte'
  import SpecialScale from './SpecialScale.svelte'
  import type { Editor } from './editor.svelte'

  let { editor, special }: { editor: Editor; special: boolean } = $props()
  let filter = $state('')
  let comparePath = $state('')
  let presentation = $state('context')

  const groups = $derived(editor.groupedRoles(special, filter))
  const backgrounds = $derived(editor.grounds)
  const ground = $derived(backgrounds.some(role => role.path === comparePath) ? comparePath : backgrounds.find(role => role.path === 'background/base')?.path ?? backgrounds[0]?.path ?? '')
  const selectedRole = $derived(editor.roles.find(role => role.path === editor.selectedRolePath))
  // A new role: its path and how it is shown; Stylos's draft records no new roles.
  let adding = $state(false)
  let newPath = $state('')
  let newKind = $state<RoleKind>('surface')
  let addProblem = $state('')
  // A refused role is said in the dialog, by its path, not behind it.
  function add() {
    if (editor.addRole(newPath, newKind)) { adding = false; newPath = ''; addProblem = ''; return }
    addProblem = editor.notice
    editor.notice = ''
  }
  const count = (area: (typeof groups)[number]) => area.sections.reduce((total, section) => total + section.families.reduce((sum, family) => sum + family.roles.length, 0), 0)
</script>

{#if special}{#each editor.rules as rule (rule.id)}<SpecialScale {editor} {rule} />{/each}{/if}

<div class="roles-workspace" class:with-inspector={!special}>
  <section class="roles-panel">
    <div class="roles-toolbar">
      <div class="search-field"><InputSearch size="small" labelText="Find a role" bind:value={filter} hasPlaceholder placeholderText="Filter by role, hue or state…" /></div>
      <Switcher size="small" bind:value={presentation} accessibleName="Role presentation">
        <SwitcherItem value="context" labelText="In context" />
        <SwitcherItem value="swatches" labelText="Swatches" />
      </Switcher>
      {#if !special && !editor.isStylos}
        <Button variant="outline" tone="base" size="small" labelText="Add role" onclick={() => { adding = true }} />
      {/if}
      <div class="ground-field">
        <Select size="small" labelText="Preview background" bind:value={() => ground, path => { comparePath = path }} inputText={ground} maxHeight="280px">
          {#each backgrounds as role (role.path)}<DropdownItemDefault value={role.path} labelText={role.path} />{/each}
        </Select>
      </div>
    </div>
    {#each groups as area (area.area)}
      <div class="role-area">
        <Accordion size="small" headingLevel="2" isExpanded labelText={`${roleLabel(area.area)} · ${count(area)}`}>
          {#each area.sections as section (section.name)}
            <section class="role-section" aria-label={`${roleLabel(area.area)}${section.name ? ` / ${roleLabel(section.name)}` : ''}`}>
              {#if section.name}<h3>{roleLabel(section.name)}</h3>{/if}
              {#if section.states.length}
                <div class="state-headings" aria-hidden="true" style:--states={section.states.length}><span></span>{#each section.states as state (state)}<span>{roleLabel(state)}</span>{/each}</div>
              {/if}
              {#each section.families as family (family.name)}
                <div class={family.states ? 'role-family' : 'role-grid'} style:--states={family.states?.length} role="group" aria-label={[area.area, section.name, family.name].filter(Boolean).map(roleLabel).join(' / ')}>
                  {#if family.name || family.states}<h4>{roleLabel(family.name)}</h4>{/if}
                  {#each family.roles as role (role.path)}
                    <RoleCard {editor} {role} columns={family.states} comparePath={ground} swatches={presentation === 'swatches'} selected={!special && role.path === editor.selectedRolePath}
                      onSelect={() => { if (special) editor.openStep(editor.resolve(role.path).palette ?? editor.selected); else editor.selectedRolePath = role.path }} />
                  {/each}
                </div>
              {/each}
            </section>
          {/each}
        </Accordion>
      </div>
    {:else}
      <p class="empty-state">{filter ? `No roles match “${filter}”.` : special ? 'No role is made by a hue-family rule.' : 'No roles yet. Add the first with Add role.'}</p>
    {/each}
  </section>
  {#if !special && selectedRole}{#key selectedRole.path}<RoleInspector {editor} role={selectedRole} comparePath={ground} />{/key}{/if}
</div>

{#if adding}
  <Modal size="small" headingText="Add role" bind:isOpen={adding} closeAccessibleName="Close"
    primaryButtonText="Add" primaryButtonTone="primary" primaryButtonState={newPath.trim() ? 'default' : 'disabled'} onprimaryclick={add}
    secondaryButtonText="Cancel" onsecondaryclick={() => { adding = false }}>
    <div class="add-role">
      <InputText size="small" labelText="Path" hasPlaceholder placeholderText="surface/primary/default"
        bind:value={() => newPath, text => { newPath = text; addProblem = '' }} validation={addProblem ? 'error' : 'off'}
        hasAdditionalText additionalText={addProblem || 'Levels split by “/”. It starts bound to the first palette colour in every theme.'} />
      <Select size="small" labelText="Shown as" inputText={KIND_LABELS[newKind]} bind:value={() => newKind, kind => { newKind = kind as RoleKind }}>
        {#each KINDS as kind (kind)}<DropdownItemDefault value={kind} labelText={KIND_LABELS[kind]} />{/each}
      </Select>
    </div>
  </Modal>
{/if}
