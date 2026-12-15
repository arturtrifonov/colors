// Stylos Tokens: self-contained entrypoint for the account-library plugin.
// Keep this file dependency-free: Figma deploys code.ts and ui.html together.
// Two sources: Stylos's transfer (stylos-figma-colors), mapped to its light
// and dark collections; and any published Colors project
// (colors-figma-transfer), applied to the collections and modes it names. A
// project's values are marked as Colors wrote them, so a later Figma edit
// shows as a conflict (PLAN.md §6).
type Theme = 'light' | 'dark'
type Palette = Record<string, Record<Theme, string>>
type RoleRecord = { path: string; ref: Record<string, string>; alpha: Record<Theme, number>; generated: string | null }
type Bundle = { format: string; version: number; source: { fingerprint: string; version: string }; basePalette: Palette; palette: Palette; roles: RoleRecord[]; coordinates?: Record<string, { space: string; lch: number[] }> }
type Target = { collection: string; mode: string }
type Mapping = { light: Target; dark: Target; roles: { collection: string; light: string; dark: string }; includeRoles: boolean; allowRebind: boolean; allowOverwrite: boolean }
type State = { collections: VariableCollection[]; variables: Variable[] }
type CollectionPlan = { key: string; name: string; existing?: VariableCollection; modes: Map<string, string> }
type Operation = { key: string; path: string; theme: string; collection: string; mode: string; variable?: Variable; value?: RGBA; binding?: string; alpha?: number; before: VariableValue | undefined; action: 'create' | 'update' | 'unchanged'
  afterText?: string; afterColor?: string; scopes?: VariableScope[]; description?: string; mark?: boolean; unmarked?: boolean }
type Plan = { bundle?: Bundle; mapping: Mapping; state: string; collections: CollectionPlan[]; operations: Operation[]; errors: string[]; variableNames: Map<string, string> }
type TransferVariable = { name: string; scopes: string[]; description?: string; hex?: string; alpha?: number; alias?: { collection: string; name: string }; opacity?: number; preview: string; previewAlpha: number }
type Transfer = { format: string; version: number; project: { name: string; id?: string }; collections: { name: string; modes: { name: string; variables: TransferVariable[] }[] }[] }
type Options = { allowOverwrite?: boolean; allowRebind?: boolean }
const MARK = 'colors.written'
const SCOPES = ['ALL_SCOPES', 'ALL_FILLS', 'FRAME_FILL', 'SHAPE_FILL', 'TEXT_FILL', 'STROKE_COLOR', 'EFFECT_COLOR']
const THEMES: Theme[] = ['light', 'dark']
const NEW = 'new:'
const HEX = /^#[0-9a-f]{6}$/i
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function fail(message: string): never { throw new Error(message) }
function pathValid(name: string) { return /^[a-z][a-z0-9-]*\/(?:\d+|black|white)$/.test(name) && (name.startsWith('mono/') ? /^mono\/(black|white)$/.test(name) : Number(name.split('/')[1]) >= 25 && Number(name.split('/')[1]) <= 975 && String(Number(name.split('/')[1])) === name.split('/')[1]) }
function validatePalette(palette: Palette, label: string) {
  if (!palette || typeof palette !== 'object' || Array.isArray(palette) || !Object.keys(palette).length || Object.keys(palette).length > 5000) fail(`${label}: expected 1–5000 palette tokens.`)
  for (const [path, values] of Object.entries(palette)) if (!pathValid(path) || !values || Object.keys(values).length !== 2 || THEMES.some(mode => typeof values[mode] !== 'string' || !HEX.test(values[mode]))) fail(`${label}: invalid token or themes at ${path}.`)
  const numbered = Object.keys(palette).filter(path => !path.startsWith('mono/'))
  const steps = new Set(numbered.map(path => path.split('/')[1]))
  for (const hue of new Set(numbered.map(path => path.split('/')[0]))) for (const step of steps) if (!palette[`${hue}/${step}`]) fail(`${label}: ${hue} is missing step ${step}.`)
}
function validateBundle(input: unknown): Bundle {
  const bundle = input as Bundle
  if (!bundle || bundle.format !== 'stylos-figma-colors' || bundle.version !== 1 || !/^[0-9a-f]{64}$/.test(bundle.source?.fingerprint) || !Array.isArray(bundle.roles) || bundle.roles.length > 20000) fail('Use Export for Figma → Advanced → Download plugin transfer in Colors. Native DTCG files go to Figma Variables → Import mode.')
  validatePalette(bundle.palette, 'Palette')
  validatePalette(bundle.basePalette, 'Source palette')
  for (const path of Object.keys(bundle.basePalette)) if (!bundle.palette[path]) fail(`The bundle removes source token ${path}.`)
  const names = new Set<string>()
  for (const role of bundle.roles) {
    if (!role || !/^(surface|text|background|border|shadow)\/[a-z0-9/-]+$/.test(role.path) || role.path.includes('//') || role.path.endsWith('/') || names.has(role.path)) fail('Invalid or duplicate role path.')
    names.add(role.path)
    for (const theme of THEMES) {
      const ref = role.ref?.[theme] ?? role.ref?.default
      if (typeof ref !== 'string' || !ref.startsWith('palette/') || !bundle.palette[ref.slice(8)] || typeof role.alpha?.[theme] !== 'number' || !Number.isFinite(role.alpha[theme]) || role.alpha[theme] < 0 || role.alpha[theme] > 1) fail(`Invalid reference or opacity: ${role.path} (${theme}).`)
    }
  }
  // Coordinates are editor metadata, never a value written into Figma. Validate
  // their shape before preserving them in a return draft.
  if (bundle.coordinates) for (const [key, point] of Object.entries(bundle.coordinates)) {
    const [theme, path] = key.split(':')
    if (!THEMES.includes(theme as Theme) || !bundle.palette[path] || !['oklch', 'cielch'].includes(point?.space) || !Array.isArray(point.lch) || point.lch.length !== 3 || point.lch.some(value => !Number.isFinite(value)) || point.lch[0] < 0 || point.lch[0] > 100 || point.lch[1] < 0 || point.lch[1] > (point.space === 'oklch' ? 0.5 : 150) || point.lch[2] < 0 || point.lch[2] > 360) fail(`Invalid graph coordinates: ${key}.`)
  }
  return bundle
}
function rgba(hex: string): RGBA { return { r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255, a: 1 } }
function literalHex(value: VariableValue | undefined): string | null {
  if (!value || typeof value !== 'object' || !('r' in value) || !('g' in value) || !('b' in value) || ('a' in value && value.a !== 1)) return null
  const channels = [value.r, value.g, value.b]
  if (channels.some(channel => !Number.isFinite(channel) || channel < 0 || channel > 1)) return null
  return '#' + channels.map(channel => Math.round(channel * 255).toString(16).padStart(2, '0')).join('')
}
function aliasValue(value: VariableValue | undefined): { id: string; alpha: number } | null {
  if (!value || typeof value !== 'object') return null
  if ('type' in value && value.type === 'VARIABLE_ALIAS') return { id: value.id, alpha: 1 }
  const composed = value as { color?: VariableAlias | null; opacity?: unknown }
  if (composed.color?.type === 'VARIABLE_ALIAS' && typeof composed.opacity === 'number') return { id: composed.color.id, alpha: composed.opacity / 100 }
  return null
}
function literalColor(value: VariableValue | undefined): { hex: string; alpha: number } | null {
  if (!value || typeof value !== 'object' || !('r' in value) || !('g' in value) || !('b' in value)) return null
  const channels = [value.r, value.g, value.b]
  const alpha = 'a' in value && typeof value.a === 'number' ? value.a : 1
  if (channels.some(channel => !Number.isFinite(channel) || channel < 0 || channel > 1)) return null
  return { hex: '#' + channels.map(channel => Math.round(channel * 255).toString(16).padStart(2, '0')).join(''), alpha }
}
const round = (alpha: number) => Math.round(alpha * 1000) / 1000
/** What a value is, as Colors marks it: a colour with its alpha, or an alias with its opacity. */
function signature(value: VariableValue | undefined): string | null {
  if (value === undefined) return null
  const alias = aliasValue(value)
  if (alias) return `alias:${alias.id}@${round(alias.alpha)}`
  const color = literalColor(value)
  return color ? `${color.hex}@${round(color.alpha)}` : JSON.stringify(value)
}
function marks(variable: Variable): Record<string, string> {
  try { return JSON.parse(variable.getPluginData(MARK) || '{}') } catch { return {} }
}
function validateTransfer(input: unknown): Transfer {
  const transfer = input as Transfer
  if (!transfer || transfer.format !== 'colors-figma-transfer' || transfer.version !== 1 || !Array.isArray(transfer.collections) || !transfer.collections.length || transfer.collections.length > 50) fail('This is not a Colors project transfer. Load a published project by its address, or Export for Figma → Download plugin transfer.')
  const names = new Set<string>()
  const variables = new Map<string, Set<string>>()
  let total = 0
  for (const collection of transfer.collections) {
    if (typeof collection?.name !== 'string' || !collection.name.trim() || collection.name.length > 120 || names.has(collection.name)) fail('Collections need distinct names of up to 120 characters.')
    names.add(collection.name)
    if (!Array.isArray(collection.modes) || !collection.modes.length || collection.modes.length > 10 || new Set(collection.modes.map(mode => mode?.name)).size !== collection.modes.length) fail(`${collection.name}: 1–10 modes with distinct names.`)
    const first = collection.modes[0].variables?.map(variable => variable?.name).sort()
    for (const mode of collection.modes) {
      if (typeof mode.name !== 'string' || !mode.name.trim() || mode.name.length > 120 || !Array.isArray(mode.variables)) fail(`${collection.name}: invalid mode.`)
      if (JSON.stringify(mode.variables.map(variable => variable?.name).sort()) !== JSON.stringify(first)) fail(`${collection.name}: every mode needs the same variables.`)
      total += mode.variables.length
    }
    variables.set(collection.name, new Set(first))
  }
  if (total > 40000) fail('The project has more than 40,000 values.')
  for (const collection of transfer.collections) for (const mode of collection.modes) {
    const seen = new Set<string>()
    for (const variable of mode.variables) {
      if (typeof variable.name !== 'string' || !variable.name || variable.name.length > 255 || variable.name.startsWith('/') || variable.name.endsWith('/') || variable.name.includes('//') || seen.has(variable.name)) fail(`${collection.name}: invalid or duplicate variable ${variable.name}.`)
      seen.add(variable.name)
      if (!Array.isArray(variable.scopes) || variable.scopes.some(scope => !SCOPES.includes(scope))) fail(`${collection.name}/${variable.name}: unknown scopes.`)
      if (variable.alias) {
        if (!variables.get(variable.alias.collection)?.has(variable.alias.name)) fail(`${collection.name}/${variable.name} (${mode.name}) refers to ${variable.alias.collection}/${variable.alias.name}, which the project does not hold.`)
        if (typeof variable.opacity !== 'number' || !(variable.opacity >= 0 && variable.opacity <= 1)) fail(`${collection.name}/${variable.name}: invalid opacity.`)
      } else if (typeof variable.hex !== 'string' || !HEX.test(variable.hex) || typeof variable.alpha !== 'number' || !(variable.alpha >= 0 && variable.alpha <= 1)) fail(`${collection.name}/${variable.name} (${mode.name}): invalid colour.`)
      if (typeof variable.preview !== 'string' || !HEX.test(variable.preview)) fail(`${collection.name}/${variable.name}: invalid preview.`)
    }
  }
  return transfer
}
async function readState(): Promise<State> {
  const [collections, variables] = await Promise.all([figma.variables.getLocalVariableCollectionsAsync(), figma.variables.getLocalVariablesAsync()])
  if (variables.length > 50000) fail('This file has more than 50,000 variables. Use a smaller foundations file.')
  return { collections, variables }
}
function fingerprint(state: State) {
  return JSON.stringify({ collections: state.collections.map(c => [c.id, c.name, c.remote, c.isExtension, c.modes]), variables: state.variables.map(v => [v.id, v.variableCollectionId, v.name, v.resolvedType, v.remote, v.valuesByMode]) })
}
function buildPlan(bundle: Bundle, mapping: Mapping, state: State): Plan {
  validateBundle(bundle)
  const plan: Plan = { bundle, mapping: copy(mapping), state: fingerprint(state), collections: [], operations: [], errors: [], variableNames: new Map(state.variables.map(v => [v.id, `${state.collections.find(c => c.id === v.variableCollectionId)?.name ?? 'collection'}/${v.name}`])) }
  if (!mapping?.light || !mapping?.dark || !mapping?.roles) fail('Choose target collections and modes first.')
  if (mapping.light.collection === mapping.dark.collection) fail('Stylos uses separate light and dark palette collections. Choose two different collections.')
  if (mapping.includeRoles && [mapping.light.collection, mapping.dark.collection].includes(mapping.roles.collection)) fail('The color role collection must be separate from both palette collections.')
  if (mapping.includeRoles && mapping.roles.light === mapping.roles.dark) fail('Choose different light and dark modes for the color roles.')
  const byCollection = new Map<string, Map<string, Variable[]>>()
  for (const variable of state.variables) {
    if (!byCollection.has(variable.variableCollectionId)) byCollection.set(variable.variableCollectionId, new Map())
    const group = byCollection.get(variable.variableCollectionId)!
    if (!group.has(variable.name)) group.set(variable.name, [])
    group.get(variable.name)!.push(variable)
  }
  function target(selection: Target): CollectionPlan {
    if (typeof selection.collection !== 'string' || typeof selection.mode !== 'string' || !selection.collection || !selection.mode) fail('Choose every target collection and mode.')
    let c = plan.collections.find(item => item.key === selection.collection)
    if (!c) {
      const existing = state.collections.find(item => item.id === selection.collection)
      const name = selection.collection.startsWith(NEW) ? selection.collection.slice(NEW.length).trim() : existing?.name
      if (!name || name.length > 120 || existing?.remote || existing?.isExtension) fail('Choose a local, editable variable collection.')
      if (!existing && state.collections.some(item => item.name === name)) fail(`A collection named ${name} already exists. Select it explicitly or refresh the list.`)
      c = { key: selection.collection, name, existing, modes: new Map() }
      plan.collections.push(c)
    }
    const mode = c.existing?.modes.find(item => item.modeId === selection.mode)
    const name = selection.mode.startsWith(NEW) ? selection.mode.slice(NEW.length).trim() : mode?.name
    if (!name || name.length > 120 || (!mode && !selection.mode.startsWith(NEW))) fail(`Choose a valid mode for ${c.name}.`)
    if (!mode && c.existing?.modes.some(item => item.name === name)) fail(`${c.name} already has mode ${name}. Refresh and select that mode.`)
    c.modes.set(selection.mode, name)
    return c
  }
  function variableFor(c: CollectionPlan, name: string) {
    const matches = c.existing ? byCollection.get(c.existing.id)?.get(name) ?? [] : []
    if (matches.length > 1) plan.errors.push(`${c.name}/${name}: duplicate names; choose a collection with unique variable names.`)
    const variable = matches[0]
    if (variable && (variable.remote || variable.resolvedType !== 'COLOR')) plan.errors.push(`${c.name}/${name}: expected an editable COLOR variable.`)
    return variable
  }
  const paletteOps = new Map<string, Operation>()
  for (const theme of THEMES) {
    const selected = mapping[theme]
    const collection = target(selected)
    for (const [path, values] of Object.entries(bundle.palette)) {
      const variable = variableFor(collection, path)
      const before = variable?.valuesByMode[selected.mode]
      if (variable && before === undefined && !selected.mode.startsWith(NEW)) plan.errors.push(`${collection.name}/${variable.name}: existing mode has no explicit value; repair it before importing.`)
      const value = rgba(values[theme])
      const currentHex = literalHex(before)
      const same = currentHex === values[theme].toLowerCase()
      if (variable && before !== undefined && !same && !mapping.allowOverwrite && currentHex !== bundle.basePalette[path]?.[theme]?.toLowerCase()) plan.errors.push(`${collection.name}/${path}: changed in Figma since the source snapshot. Review it or enable overwrite.`)
      const operation: Operation = { key: `${selected.collection}:${path}`, path, theme, collection: selected.collection, mode: selected.mode, variable, before, value, action: variable ? same ? 'unchanged' : 'update' : 'create' }
      paletteOps.set(`${theme}:${path}`, operation)
      plan.operations.push(operation)
    }
  }
  if (mapping.includeRoles) for (const theme of THEMES) {
    const selected = { collection: mapping.roles.collection, mode: mapping.roles[theme] }
    const collection = target(selected)
    for (const role of bundle.roles) {
      const path = (role.ref[theme] ?? role.ref.default).slice(8)
      const binding = paletteOps.get(`${theme}:${path}`)!
      const variable = variableFor(collection, role.path)
      const before = variable?.valuesByMode[selected.mode]
      if (variable && before === undefined && !selected.mode.startsWith(NEW)) plan.errors.push(`${collection.name}/${variable.name}: existing mode has no explicit value; repair it before importing.`)
      const alias = aliasValue(before)
      const sameBinding = Boolean(alias && binding.variable && alias.id === binding.variable.id)
      const same = sameBinding && alias!.alpha === role.alpha[theme]
      if (variable && before !== undefined && !sameBinding && !mapping.allowRebind) plan.errors.push(`${collection.name}/${role.path} (${theme}): its existing binding would change. Enable role rebinding only after reviewing this target.`)
      plan.operations.push({ key: `${selected.collection}:${role.path}`, path: role.path, theme, collection: selected.collection, mode: selected.mode, variable, before, binding: binding.key, alpha: role.alpha[theme], action: variable ? same ? 'unchanged' : 'update' : 'create' })
    }
  }
  return plan
}
/** A project's collections and modes by name, created where missing; a value
 * that differs is a conflict unless Colors wrote the one now in Figma. */
function buildTransferPlan(transfer: Transfer, options: Options, state: State): Plan {
  validateTransfer(transfer)
  const allowOverwrite = Boolean(options?.allowOverwrite), allowRebind = Boolean(options?.allowRebind)
  const plan: Plan = { mapping: { allowOverwrite, allowRebind } as Mapping, state: fingerprint(state), collections: [], operations: [], errors: [], variableNames: new Map(state.variables.map(v => [v.id, `${state.collections.find(c => c.id === v.variableCollectionId)?.name ?? 'collection'}/${v.name}`])) }
  const byCollection = new Map<string, Map<string, Variable[]>>()
  for (const variable of state.variables) {
    if (!byCollection.has(variable.variableCollectionId)) byCollection.set(variable.variableCollectionId, new Map())
    const group = byCollection.get(variable.variableCollectionId)!
    if (!group.has(variable.name)) group.set(variable.name, [])
    group.get(variable.name)!.push(variable)
  }
  const planned = new Map<string, CollectionPlan>()
  for (const collection of transfer.collections) {
    const matches = state.collections.filter(c => c.name === collection.name && !c.remote && !c.isExtension)
    if (matches.length > 1) plan.errors.push(`${collection.name}: more than one local collection has this name. Rename the others first.`)
    const existing = matches[0]
    const c: CollectionPlan = { key: existing?.id ?? NEW + collection.name, name: collection.name, existing, modes: new Map() }
    for (const mode of collection.modes) {
      const found = existing?.modes.filter(item => item.name === mode.name) ?? []
      if (found.length > 1) plan.errors.push(`${collection.name}: more than one mode is named ${mode.name}.`)
      c.modes.set(found[0]?.modeId ?? NEW + mode.name, mode.name)
    }
    plan.collections.push(c)
    planned.set(collection.name, c)
  }
  const variableFor = (c: CollectionPlan, name: string) => {
    const matches = c.existing ? byCollection.get(c.existing.id)?.get(name) ?? [] : []
    if (matches.length > 1) plan.errors.push(`${c.name}/${name}: duplicate names; give each variable a unique name.`)
    const variable = matches[0]
    if (variable && (variable.remote || variable.resolvedType !== 'COLOR')) plan.errors.push(`${c.name}/${name}: expected an editable COLOR variable.`)
    return variable
  }
  const found = new Map<string, Variable | undefined>()
  for (const collection of transfer.collections) for (const variable of collection.modes[0].variables) {
    const c = planned.get(collection.name)!
    found.set(`${c.key}:${variable.name}`, variableFor(c, variable.name))
  }
  for (const collection of transfer.collections) {
    const c = planned.get(collection.name)!
    for (const mode of collection.modes) {
      const modeKey = [...c.modes].find(([, name]) => name === mode.name)![0]
      for (const item of mode.variables) {
        const key = `${c.key}:${item.name}`
        const variable = found.get(key)
        const before = variable && !modeKey.startsWith(NEW) ? variable.valuesByMode[modeKey] : undefined
        if (variable && before === undefined && !modeKey.startsWith(NEW)) plan.errors.push(`${c.name}/${item.name} (${mode.name}): the existing mode has no value; repair it before importing.`)
        const operation: Operation = { key, path: item.name, theme: mode.name, collection: c.key, mode: modeKey, variable, before, action: 'create', mark: true,
          scopes: item.scopes as VariableScope[], afterColor: item.preview, ...(item.description ? { description: item.description } : {}) }
        let same = false
        if (item.alias) {
          const target = planned.get(item.alias.collection)!
          const targetVariable = found.get(`${target.key}:${item.alias.name}`)
          operation.binding = `${target.key}:${item.alias.name}`
          operation.alpha = item.opacity ?? 1
          operation.afterText = `Alias ${item.alias.collection}/${item.alias.name}${operation.alpha === 1 ? '' : ` · ${Math.round(operation.alpha * 100)}%`}`
          const alias = aliasValue(before)
          same = Boolean(alias && targetVariable && alias.id === targetVariable.id && round(alias.alpha) === round(operation.alpha))
        } else {
          operation.value = { ...rgba(item.hex!), a: item.alpha! }
          operation.afterText = `${item.hex!.toLowerCase()}${item.alpha === 1 ? '' : ` · ${Math.round(item.alpha! * 100)}%`}`
          const color = literalColor(before)
          same = Boolean(color && color.hex === item.hex!.toLowerCase() && round(color.alpha) === round(item.alpha!))
        }
        operation.action = variable ? same ? 'unchanged' : 'update' : 'create'
        // A value that already matches but carries no mark of Colors is taken
        // over on Apply: nothing changes but the mark.
        if (variable && before !== undefined && same) operation.unmarked = marks(variable)[modeKey] !== signature(before)
        if (variable && before !== undefined && !same) {
          const mark = marks(variable)[modeKey]
          if (mark !== signature(before)) {
            const why = mark ? 'changed in Figma since Colors last wrote it' : 'differs, and Colors did not write it'
            if (item.alias ? !allowRebind : !allowOverwrite) plan.errors.push(`${c.name}/${item.name} (${mode.name}): ${why}. Review it, then enable ${item.alias ? 'rebinding' : 'overwrite'}.`)
          }
        }
        plan.operations.push(operation)
      }
    }
  }
  return plan
}
function describeValue(value: VariableValue | undefined, names: Map<string, string>) {
  if (value === undefined) return 'Not set'
  const alias = aliasValue(value)
  return literalHex(value) ?? (alias ? `Alias ${names.get(alias.id) ?? alias.id}${alias.alpha === 1 ? '' : ` · ${Math.round(alias.alpha * 100)}%`}` : JSON.stringify(value))
}
function preview(plan: Plan) {
  const added = new Set(plan.operations.filter(op => !op.variable).map(op => op.key)).size
  const byRole = new Map((plan.bundle?.roles ?? []).map(role => [role.path, role]))
  const byKey = new Map(plan.operations.map(op => [op.key, op]))
  const followsPalette = (op: Operation) => op.action === 'unchanged' && Boolean(op.binding && byKey.get(op.binding)?.action === 'update')
  return {
    createVariables: added, updateValues: plan.operations.filter(op => op.action === 'update').length,
    unchanged: plan.operations.filter(op => op.action === 'unchanged').length,
    takeOver: plan.operations.filter(op => op.unmarked).length,
    affectedRoles: plan.operations.filter(followsPalette).length,
    createCollections: plan.collections.filter(c => !c.existing).map(c => c.name),
    targets: plan.collections.map(c => ({ name: c.name, modes: [...c.modes].map(([key, name]) => ({ name, create: key.startsWith(NEW) })) })),
    errors: plan.errors,
    rows: plan.operations.map(op => {
      const role = byRole.get(op.path)
      return ({
      path: op.path, theme: op.theme, collection: plan.collections.find(c => c.key === op.collection)!.name,
      before: describeValue(op.before, plan.variableNames),
      after: op.afterText ?? (op.value ? plan.bundle!.palette[op.path][op.theme as Theme] : `${role!.ref[op.theme] ?? role!.ref.default}${op.alpha === 1 ? '' : ` · ${Math.round(op.alpha! * 100)}%`}`), action: op.action,
      followsPalette: followsPalette(op), beforeColor: literalHex(op.before) ?? literalColor(op.before)?.hex ?? null,
      afterColor: op.afterColor ?? (op.value ? plan.bundle!.palette[op.path][op.theme as Theme] : plan.bundle!.palette[(role!.ref[op.theme] ?? role!.ref.default).slice(8)][op.theme as Theme]),
    })}),
  }
}
async function applyPlan(plan: Plan) {
  const current = await readState()
  if (fingerprint(current) !== plan.state) fail('Variables or modes changed after preview. Review changes again before applying.')
  if (plan.errors.length) fail('Resolve the preview conflicts before applying.')
  const createdCollections: VariableCollection[] = []
  const createdModes: { collection: VariableCollection; id: string }[] = []
  const createdVariables: Variable[] = []
  const restored: { variable: Variable; mode: string; value: VariableValue | undefined }[] = []
  const collections = new Map<string, VariableCollection>()
  const modes = new Map<string, string>()
  const variables = new Map<string, Variable>()
  figma.commitUndo()
  try {
    for (const c of plan.collections) {
      const collection = c.existing ?? figma.variables.createVariableCollection(c.name)
      collections.set(c.key, collection)
      if (!c.existing) createdCollections.push(collection)
      let first = true
      for (const [key, name] of c.modes) {
        let id = key
        if (key.startsWith(NEW)) {
          if (!c.existing && first) { id = collection.defaultModeId; collection.renameMode(id, name) }
          else { id = collection.addMode(name); createdModes.push({ collection, id }) }
        }
        modes.set(`${c.key}:${key}`, id)
        first = false
      }
    }
    // Create every variable before writing aliases, so forward references work.
    for (const op of plan.operations) {
      if (variables.has(op.key)) continue
      const variable = op.variable ?? figma.variables.createVariable(op.path, collections.get(op.collection)!, 'COLOR')
      if (!op.variable) {
        createdVariables.push(variable)
        const area = op.path.split('/')[0]
        variable.scopes = op.scopes ?? (op.value ? ['ALL_FILLS', 'STROKE_COLOR', 'EFFECT_COLOR'] : area === 'text' ? ['TEXT_FILL'] : area === 'border' ? ['STROKE_COLOR'] : area === 'shadow' ? ['EFFECT_COLOR'] : ['FRAME_FILL', 'SHAPE_FILL'])
        if (op.description) variable.description = op.description
      }
      variables.set(op.key, variable)
    }
    for (const op of plan.operations) {
      if (op.action === 'unchanged') continue
      const variable = variables.get(op.key)!
      const mode = modes.get(`${op.collection}:${op.mode}`)!
      if (op.variable) restored.push({ variable, mode, value: op.before === undefined ? undefined : copy(op.before) })
      let value: VariableValue
      if (op.value) value = op.value
      else {
        const alias = figma.variables.createVariableAlias(variables.get(op.binding!)!)
        // The account-library compiler can lag the September 2026 Plugin API.
        // Keep its legacy typings compatible with documented composed colors.
        value = op.alpha === 1 ? alias : { color: alias, opacity: op.alpha! * 100 } as unknown as VariableValue
      }
      variable.setValueForMode(mode, value)
    }
    // A project's values are marked as written, unchanged ones too, so a later
    // edit in Figma is told from one Colors made.
    const written = new Map<Variable, Record<string, string>>()
    for (const op of plan.operations) {
      if (!op.mark) continue
      const variable = variables.get(op.key)!
      const mode = modes.get(`${op.collection}:${op.mode}`)!
      if (!written.has(variable)) written.set(variable, marks(variable))
      written.get(variable)![mode] = signature(variable.valuesByMode[mode])!
    }
    for (const [variable, data] of written) variable.setPluginData(MARK, JSON.stringify(data))
    figma.commitUndo()
  } catch (error) {
    const recovery: string[] = []
    for (const item of restored.reverse()) try {
      // Unset values only occur in newly created modes, which are removed below.
      if (item.value !== undefined && !equal(item.variable.valuesByMode[item.mode], item.value)) item.variable.setValueForMode(item.mode, item.value)
    } catch (rollback) { recovery.push(String(rollback)) }
    for (const variable of createdVariables.reverse()) try { variable.remove() } catch (rollback) { recovery.push(String(rollback)) }
    for (const item of createdModes.reverse()) try { item.collection.removeMode(item.id) } catch (rollback) { recovery.push(String(rollback)) }
    for (const collection of createdCollections.reverse()) try { collection.remove() } catch (rollback) { recovery.push(String(rollback)) }
    if (recovery.length) fail(`Import failed and rollback was incomplete. Use Figma Undo and inspect the file. ${String(error)}; ${recovery.join('; ')}`)
    fail(`Import cancelled; changes rolled back. ${String(error)}. If a mode limit or composed color is unsupported, check the file plan or update Figma.`)
  }
}
async function exportDraft(bundle: Bundle, mapping: Mapping) {
  const state = await readState()
  const palette: Palette = {}
  for (const theme of THEMES) {
    const target = mapping[theme]
    const collection = state.collections.find(c => c.id === target.collection)
    if (!collection || !collection.modes.some(mode => mode.modeId === target.mode)) fail('Select existing palette collections and modes before exporting from Figma.')
    for (const variable of state.variables.filter(v => v.variableCollectionId === collection.id && v.resolvedType === 'COLOR' && pathValid(v.name))) {
      const hex = literalHex(variable.valuesByMode[target.mode])
      if (!hex) fail(`${collection.name}/${variable.name} is an alias, translucent or unset. Palette export requires opaque literal colors.`)
      if (!palette[variable.name]) palette[variable.name] = {} as Record<Theme, string>
      if (palette[variable.name][theme]) fail(`Duplicate palette name ${variable.name}.`)
      palette[variable.name][theme] = hex
    }
  }
  validatePalette(palette, 'Figma palette')
  for (const path of Object.keys(bundle.basePalette)) if (!palette[path]) fail(`Figma is missing source token ${path}. Choose the correct collections.`)
  const changes: { path: string; mode: Theme; before: string | null; after: string }[] = []
  for (const [path, values] of Object.entries(palette)) for (const mode of THEMES) {
    const before = bundle.basePalette[path]?.[mode] ?? null
    if (before?.toLowerCase() !== values[mode]) changes.push({ path: `palette/${path}`, mode, before, after: values[mode] })
  }
  // Figma exports HEX only: graph coordinates must be recomputed in the editor.
  // Returning old LCH after an independent Figma edit would resurrect stale data.
  return { format: 'stylos-color-changes', version: 2, base: bundle.source.fingerprint, changes, coordinates: {} }
}

// PLUGIN BOOTSTRAP — install the message handler before opening the iframe.
let bundle: Bundle | null = null
let transfer: Transfer | null = null
let pending: Plan | null = null
let reviewId = 0
let busy = false
const emit = (message: object) => figma.ui.postMessage(message)
async function sendCollections(send: (message: object) => void) {
  const state = await readState()
  send({ type: 'collections', collections: state.collections.filter(c => !c.remote && !c.isExtension).map(c => ({ id: c.id, name: c.name, modes: c.modes })) })
}
figma.ui.onmessage = async (message) => {
  if (!message || typeof message.type !== 'string') return
  if (message.type === 'invalidate') { pending = null; return }
  if (message.type === 'resize') {
    try { if (Number.isFinite(message.height)) figma.ui.resize(560, Math.max(360, Math.min(720, Math.round(message.height)))) } catch { /* Some embedded hosts keep their own panel size. */ }
    return
  }
  const requestId = Number.isSafeInteger(message.requestId) ? message.requestId : null
  const send = (response: object) => emit({ ...response, requestId })
  // Retried startup messages can arrive while the first async read is pending.
  // A readiness reply is sufficient; do not interrupt that read with an error.
  if (busy) {
    if (message.type === 'init') return
    send({ type: 'error', message: 'Wait for the current operation to finish.' })
    return
  }
  busy = true
  try {
    if (message.type === 'init') {
      await sendCollections(send)
      let address = ''
      try { address = String(await figma.clientStorage.getAsync('projectAddress') ?? '') } catch { /* nothing remembered */ }
      send({ type: 'ready', address })
    } else if (message.type === 'remember') {
      // The project the plugin opens with next time; empty for Stylos.
      await figma.clientStorage.setAsync('projectAddress', typeof message.address === 'string' ? message.address.slice(0, 500) : '')
    }
    else if (message.type === 'load') {
      if (typeof message.text !== 'string' || message.text.length > 2_000_000) fail('Choose a JSON file smaller than 2 MB.')
      pending = null; bundle = null; transfer = null
      const data = JSON.parse(message.text)
      if (data?.format === 'colors-figma-transfer') {
        transfer = copy(validateTransfer(data))
        await sendCollections(send)
        send({ type: 'loaded', kind: 'project', name: transfer.project.name, collections: transfer.collections.length, variables: transfer.collections.reduce((sum, c) => sum + c.modes[0].variables.length, 0), modes: transfer.collections.reduce((sum, c) => sum + c.modes.length, 0) })
      } else {
        bundle = copy(validateBundle(data))
        await sendCollections(send)
        send({ type: 'loaded', kind: 'stylos', palette: Object.keys(bundle.palette).length, roles: bundle.roles.length, version: bundle.source.version, fingerprint: bundle.source.fingerprint })
      }
    } else if (message.type === 'preview') {
      pending = null
      if (!bundle && !transfer) fail('Load colors first.')
      pending = transfer ? buildTransferPlan(transfer, message.mapping, await readState()) : buildPlan(bundle!, message.mapping, await readState())
      reviewId++
      send({ type: 'preview', reviewId, ...preview(pending) })
    } else if (message.type === 'apply') {
      if (!pending || message.reviewId !== reviewId) fail('Review changes before applying.')
      const plan = pending; pending = null
      const result = preview(plan)
      await applyPlan(plan)
      await sendCollections(send)
      send({ type: 'applied', ...result, message: 'Tokens applied. Use Figma Undo to revert this import.' })
    } else if (message.type === 'export') {
      if (!bundle) fail('Taking a palette back to Colors works with the Stylos transfer only.')
      send({ type: 'download', name: 'stylos-colors.from-figma.draft.json', text: JSON.stringify(await exportDraft(bundle, message.mapping), null, 2) + '\n' })
    } else fail('Unknown plugin command. Reopen Stylos Tokens and try again.')
  } catch (error) { pending = null; send({ type: 'error', message: error instanceof Error ? error.message : String(error) }) }
  finally { busy = false; send({ type: 'idle' }) }
}
figma.showUI(__html__, { width: 560, height: 600, themeColors: true })
try {
  // Relaunch metadata is optional in embedded hosts. It must not prevent the
  // import UI and its message handler from starting when the host lacks it.
  figma.root.setRelaunchData({ '314b1bc6-3c77-43ae-adee-0fa63868958a': 'Import and export Stylos color tokens' })
} catch { /* The standalone plugin still uses the manifest relaunch command. */ }
