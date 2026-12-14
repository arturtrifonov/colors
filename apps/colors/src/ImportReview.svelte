<script lang="ts">
  // The import review (PLAN.md §4): what was recognised in token files, and the
  // answers that settle what it could not tell. Nothing is made until Create.
  // Answers are overrides passed to build.mjs, so adding or removing a file
  // recognises the set again and keeps every answer given.
  import { Accordion, AlertInline, ButtonIcon, DropdownItemDefault, Icon, InputText, Modal, Select, ToggleLabel, Uploader } from '@stylos/ui'
  import { readDocuments } from './import/read.mjs'
  import { buildProject, describeImport, failedImport, isTokenDocument } from './import/build.mjs'
  import type { ImportResult, Overrides } from './import/build.mjs'
  import { colorValue } from './project.mjs'
  import type { Project, RoleKind } from './project.mjs'
  import { readJsonFiles } from './editor.svelte'
  import type { TokenInput } from './editor.svelte'

  let { inputs: initial, onCreate, onClose }: {
    inputs: TokenInput[]; onCreate: (project: Project, notice: string) => void; onClose: () => void
  } = $props()

  const KINDS: RoleKind[] = ['surface', 'text', 'border', 'shadow']
  const NONE = 'none'
  const today = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  let isOpen = $state(true)
  // svelte-ignore state_referenced_locally
  let inputs = $state.raw<TokenInput[]>(initial)
  let fileProblem = $state('')
  let name = $state(`Imported ${today}`)
  let themeNames = $state<Record<string, string>>({})
  // A collection's name is kept against each of its files, not its position:
  // unnamed collections are numbered in order, so removing one renumbers the rest.
  let namesByFile = $state<Record<string, string>>({})
  let kinds = $state<Record<string, RoleKind>>({})
  let keepRoles = $state<string[]>([])

  // Malformed files must not take the window down: what cannot be read or
  // recognised is shown as a problem, with the file it came from.
  const reading = $derived.by(() => {
    const problems: string[] = []
    const read = inputs.flatMap(input => {
      try { return readDocuments([input]) } catch (error) { problems.push(`${input.name} could not be read: ${(error as Error).message}`); return [] }
    })
    return { files: read, problems }
  })
  const files = $derived(reading.files)
  function attempt(answers: Overrides): ImportResult {
    if (reading.problems.length) return failedImport(inputs.map(input => input.name), reading.problems)
    try { return buildProject(files, answers) }
    catch (error) { return failedImport(inputs.map(input => input.name), [`The files could not be recognised: ${(error as Error).message}`]) }
  }
  // What was recognised before any name or kind was answered: what was asked,
  // so an answered role stays in view, and which files each collection holds.
  const baseline = $derived(attempt({ keepRoles }))
  const asked = $derived(baseline.questions)
  const collectionFiles = (id: string) => baseline.files.filter(file => file.collection === id).map(file => file.name)
  const collectionNames = $derived(Object.fromEntries(baseline.summary.collections.flatMap(c => {
    const answer = collectionFiles(c.id).map(file => namesByFile[file]).find(text => text !== undefined)
    return answer === undefined ? [] : [[c.id, answer]]
  })))
  function nameCollection(id: string, text: string) {
    const next = { ...namesByFile }
    for (const file of collectionFiles(id)) next[file] = text
    namesByFile = next
  }
  const overrides = $derived<Overrides>({ name, themes: themeNames, collections: collectionNames, kinds, keepRoles })
  const result = $derived(attempt(overrides))
  const project = $derived(result.project)
  const summary = $derived(result.summary)
  const open = $derived(result.questions.reduce((sum, q) => sum + (q.type === 'kind' ? q.roles.length + q.lines.length : 1), 0))
  const unnamed = $derived(new Set(summary.collections.filter(c => !c.name).map(c => c.id)))

  const kindQuestion = $derived(asked.find(q => q.type === 'kind'))
  const kindGroups = $derived.by(() => {
    const groups = new Map<string, string[]>()
    for (const path of kindQuestion?.type === 'kind' ? [...kindQuestion.lines, ...kindQuestion.roles] : []) {
      const parent = path.split('/').slice(0, -1).join('/') || '(top level)'
      groups.set(parent, [...(groups.get(parent) ?? []), path])
    }
    return [...groups]
  })
  const kindOf = (path: string) => kinds[path] ?? NONE
  function setKind(paths: string[], kind: string) {
    const next = { ...kinds }
    for (const path of paths) { if (kind === NONE) delete next[path]; else next[path] = kind as RoleKind }
    kinds = next
  }
  const groupKind = (paths: string[]) => paths.every(path => kindOf(path) === kindOf(paths[0])) ? kindOf(paths[0]) : ''
  const kindLabel = (kind: string) => kind === NONE ? 'No kind' : kind === '' ? 'Mixed' : kind.charAt(0).toUpperCase() + kind.slice(1)

  function fileLabel(file: { collection: string | null; mode: string | null }) {
    const collection = file.collection ? collectionNames[file.collection]?.trim() || summary.collections.find(c => c.id === file.collection)?.name || file.collection : 'not read'
    return file.mode && file.mode !== collection ? `${collection} · ${file.mode}` : collection
  }
  const ramps = $derived(project ? project.palette.groups.filter(group => group.kind === 'ramp') : [])
  const loose = $derived(project ? project.palette.groups.filter(group => group.kind === 'loose') : [])
  const firstTheme = $derived(project?.themes[0]?.id ?? '')
  const swatch = (path: string) => project ? colorValue(project, path, firstTheme) ?? 'transparent' : 'transparent'
  const notesOf = (id: string) => {
    const notes: string[] = []
    for (const palette of summary.palettes) {
      for (const ramp of palette.ramps) if (ramp.name === id.split('/').at(-1) && ramp.inversions) notes.push(`${ramp.inversions} lightness inversion(s)`)
      for (const deviation of palette.deviations) if (deviation.group.endsWith(id)) notes.push(`steps differ: ${[...deviation.missing.map((s: string) => `−${s}`), ...deviation.extra.map((s: string) => `+${s}`)].join(' ')}`)
    }
    return [...new Set(notes)].join('; ')
  }
  // A first segment every role shares is a namespace, not an area.
  const areas = $derived.by(() => {
    const paths = Object.keys(project?.roles ?? {})
    const shared = new Set(paths.map(path => path.split('/')[0])).size === 1 && paths.every(path => path.split('/').length > 2)
    const counts = new Map<string, number>()
    for (const path of paths) {
      const area = path.split('/')[shared ? 1 : 0]
      counts.set(area, (counts.get(area) ?? 0) + 1)
    }
    return [...counts]
  })
  const following = $derived(Object.values(project?.roles ?? {}).filter(role => Object.values(role.bindings).some(binding => 'role' in binding)).length)
  const generated = $derived(project ? project.rules.reduce((sum, rule) => sum + Object.keys(rule.lines).length * (project.palette.groups.filter(g => g.kind === 'ramp' && !g.alpha && !rule.exclude.includes(g.id)).length), 0) : 0)
  const shownErrors = $derived(result.errors.slice(0, 8))

  async function add(event: Event) {
    const chosen = [...((event.currentTarget as HTMLInputElement | null)?.files ?? [])]
    fileProblem = ''
    try {
      const added = await readJsonFiles(chosen)
      const odd = added.find(input => !isTokenDocument(input.document))
      if (odd) throw new Error(`${odd.name} holds no tokens and was not added.`)
      const names = new Set(added.map(input => input.name))
      inputs = [...inputs.filter(input => !names.has(input.name)), ...added]
    } catch (error) { fileProblem = (error as Error).message }
  }
  const remove = (fileName: string) => { inputs = inputs.filter(input => input.name !== fileName) }
  function create() {
    if (!result.project) return
    isOpen = false
    onCreate(result.project, describeImport(result))
  }
</script>

<Modal size="small" width="min(1040px, 100%)" headingText="Import colours" bind:isOpen closeAccessibleName="Close import" closeOnBackdropClick={false}
  primaryButtonText="Create project" primaryButtonTone="primary" primaryButtonState={project ? 'default' : 'disabled'} onprimaryclick={create}
  secondaryButtonText="Cancel" onsecondaryclick={() => { isOpen = false; onClose() }} onclose={onClose}>
  <div class="import-review">
    <p class="import-lead">
      {#if project}
        {project.themes.length} theme(s), {Object.keys(project.palette.colors).length} colours, {Object.keys(project.roles).length + generated} roles.
        {open ? `${open} question(s) open. Answering is optional: a role without a kind previews as a surface.` : 'Nothing left to settle.'}
      {:else}
        Nothing can be made of these files yet. Fix what is listed below — often by adding the export it asks for.
      {/if}
    </p>

    <section class="import-section" aria-labelledby="import-files">
      <h3 id="import-files" class="stylos-heading-h6">Files</h3>
      <table class="import-table">
        <thead><tr><th scope="col">File</th><th scope="col">Read as</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {#each result.files as file (file.name)}
            <tr>
              <th scope="row"><code>{file.name}</code></th>
              <td>{fileLabel(file)}</td>
              <td class="action-cell">
                <ButtonIcon variant="ghost" tone="base" size="extra small" accessibleName={`Remove ${file.name}`} state={inputs.length > 1 ? 'default' : 'disabled'}
                  onclick={() => remove(file.name)}>{#snippet icon()}<Icon name="close" />{/snippet}</ButtonIcon>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
      <Uploader accept=".json,application/json" dropText="Drop more token files or" browseText="choose files"
        descriptionText="A file with the name of one already here replaces it." validation={fileProblem ? 'error' : 'off'} errorText={fileProblem} onchange={add} />
      {#if result.errors.length}
        <AlertInline size="small" type="danger" headingText={`${result.errors.length} problem(s) stop the import`} hasButtons={false} hasCloseButton={false} announcement="polite">
          <ul class="import-list">{#each shownErrors as error (error)}<li>{error}</li>{/each}</ul>
          {#if result.errors.length > shownErrors.length}<p>And {result.errors.length - shownErrors.length} more.</p>{/if}
        </AlertInline>
      {/if}
    </section>

    {#if project}
      <section class="import-section" aria-labelledby="import-project">
        <h3 id="import-project" class="stylos-heading-h6">Project and themes</h3>
        <div class="import-fields">
          <InputText size="small" labelText="Project name" bind:value={name} />
          {#each result.themes as theme (theme.id)}
            <InputText size="small" labelText={`Theme from mode “${theme.mode}”`} hasPlaceholder placeholderText={theme.name}
              bind:value={() => themeNames[theme.id] ?? '', text => { themeNames = { ...themeNames, [theme.id]: text } }} />
          {/each}
        </div>
      </section>

      <section class="import-section" aria-labelledby="import-collections">
        <h3 id="import-collections" class="stylos-heading-h6">Collections</h3>
        <table class="import-table">
          <thead><tr><th scope="col">Collection</th><th scope="col">Holds</th><th scope="col">Modes</th></tr></thead>
          <tbody>
            {#each summary.collections as collection (collection.id)}
              <tr>
                <th scope="row">
                  {#if unnamed.has(collection.id) && collection.kind !== 'other'}
                    <InputText size="extra small" labelText="Name" hasLabel={false} accessibleName={`Name of ${collection.id}`} hasPlaceholder
                      placeholderText={`${collection.id} — name not in the export`}
                      bind:value={() => collectionNames[collection.id] ?? '', text => nameCollection(collection.id, text)} />
                  {:else}<code>{collection.name ?? collection.id}</code>{/if}
                </th>
                <td>{collection.kind === 'other' ? 'no colours (left out)' : `${collection.literal} colours, ${collection.alias} references`}</td>
                <td>{collection.modes.filter(Boolean).join(', ') || '—'}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>

      <section class="import-section" aria-labelledby="import-palette">
        <h3 id="import-palette" class="stylos-heading-h6">Palette</h3>
        <p class="import-note">{project.palette.themed ? 'Each theme has its own values.' : 'One palette serves every theme.'} Shown in {project.themes[0].name}.</p>
        <table class="import-table">
          <thead><tr><th scope="col">Group</th><th scope="col">Colours</th><th scope="col">Notes</th></tr></thead>
          <tbody>
            {#each [...ramps, ...loose] as group (group.id)}
              <tr>
                <th scope="row"><code>{group.id}</code></th>
                <td>
                  <div class="import-swatches" title={group.members.join(', ')}>
                    {#each group.members as path (path)}<span style:background={swatch(path)}></span>{/each}
                  </div>
                </td>
                <td class="import-notes">{[
                  group.kind === 'loose' ? `${group.members.length} loose` : `${group.members.length} steps, ${group.members[0].split('/').at(-1)}–${group.members.at(-1)?.split('/').at(-1)}`,
                  group.alpha ? 'alpha' : '', group.variantOf ? `variant of ${group.variantOf}` : '', notesOf(group.id),
                ].filter(Boolean).join(' · ')}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>

      <section class="import-section" aria-labelledby="import-roles">
        <h3 id="import-roles" class="stylos-heading-h6">Roles</h3>
        <p class="import-note">
          {areas.map(([area, count]) => `${area} ${count}`).join(' · ')}{following ? ` · ${following} follow another role` : ''}
        </p>
        {#if result.families.length}
          <table class="import-table">
            <thead><tr><th scope="col">Repeated for every hue</th><th scope="col">Lines</th><th scope="col">Hues</th><th scope="col">Kept</th></tr></thead>
            <tbody>
              {#each result.families as family (family.templates.join())}
                <tr>
                  <th scope="row"><code>{family.id}</code></th>
                  <td title={family.templates.join('\n')}>{family.templates.length}</td>
                  <td title={family.hues.join(', ')}>{family.hues.length}</td>
                  <td>
                    <ToggleLabel size="extra small" labelText="As a rule" accessibleName={`Keep ${family.id} as a rule, edited once per line; off keeps every role apart`}
                      bind:isChecked={() => family.folded ? 'true' : 'false', checked => {
                        keepRoles = checked === 'true' ? keepRoles.filter(t => !family.templates.includes(t)) : [...keepRoles, ...family.templates]
                      }} />
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </section>

      {#if kindGroups.length}
        <section class="import-section" aria-labelledby="import-kinds">
          <h3 id="import-kinds" class="stylos-heading-h6">Preview kinds</h3>
          <p class="import-note">Neither the scopes nor the names of these tell how they are used. A kind sets their preview and contrast checks.</p>
          {#each kindGroups as [group, paths] (group)}
            <div class="import-kind-group">
              <div class="import-kind-row">
                <code>{group}</code><span class="muted">{paths.length}</span>
                <Select size="extra small" hasLabel={false} accessibleName={`Kind for every role in ${group}`} inputText={kindLabel(groupKind(paths))} hasPlaceholder placeholderText="Mixed"
                  bind:value={() => groupKind(paths), kind => setKind(paths, kind)}>
                  {#each [NONE, ...KINDS] as kind (kind)}<DropdownItemDefault value={kind} labelText={kindLabel(kind)} />{/each}
                </Select>
              </div>
              {#if paths.length > 1}
                <Accordion size="extra small" labelText="One by one">
                  {#each paths as path (path)}
                    <div class="import-kind-row">
                      <code>{path.split('/').at(-1)}</code>
                      <Select size="extra small" hasLabel={false} accessibleName={`Kind of ${path}`} inputText={kindLabel(kindOf(path))}
                        bind:value={() => kindOf(path), kind => setKind([path], kind)}>
                        {#each [NONE, ...KINDS] as kind (kind)}<DropdownItemDefault value={kind} labelText={kindLabel(kind)} />{/each}
                      </Select>
                    </div>
                  {/each}
                </Accordion>
              {/if}
            </div>
          {/each}
        </section>
      {/if}
    {/if}

    {#if result.warnings.length}
      <Accordion size="small" labelText={`${result.warnings.length} warning(s)`}>
        <ul class="import-list">{#each result.warnings as warning (warning)}<li>{warning}</li>{/each}</ul>
      </Accordion>
    {/if}
  </div>
</Modal>
