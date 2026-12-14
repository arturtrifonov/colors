// A project as the Figma plugin applies it (PLAN.md §6): its Figma files read
// into collections, modes and variables, each a colour or an alias by
// collection and variable name. The server serves a published project this
// way at /projects/<id>.figma.json; Export for Figma downloads it for an
// unpublished one. Stylos keeps its own transfer, figma-bundle.mjs.

import { createProjectFigmaFiles } from './figma-export.mjs'

/** @typedef {{name:string, scopes:string[], description?:string, hex?:string, alpha?:number, alias?:{collection:string, name:string}, opacity?:number, preview:string, previewAlpha:number}} TransferVariable */
/** @typedef {{format:'colors-figma-transfer', version:1, project:{name:string, id?:string}, collections:{name:string, modes:{name:string, variables:TransferVariable[]}[]}[]}} FigmaTransfer */

export const TRANSFER_FORMAT = 'colors-figma-transfer'

/** @param {import('./project.mjs').Project} project @param {{id?:string}} [meta] @returns {FigmaTransfer} */
export function createFigmaTransfer(project, meta = {}) {
  /** @type {FigmaTransfer['collections']} */
  const collections = []
  for (const file of createProjectFigmaFiles(project)) {
    let collection = collections.find(each => each.name === file.collection)
    if (!collection) collections.push(collection = { name: file.collection, modes: [] })
    /** @type {TransferVariable[]} */
    const variables = []
    const walk = (/** @type {Record<string, any>} */ node, /** @type {string[]} */ path) => {
      for (const [key, child] of Object.entries(node)) {
        if (key.startsWith('$') || !child || typeof child !== 'object') continue
        if (!('$value' in child)) { walk(child, [...path, key]); continue }
        const extensions = child.$extensions ?? {}
        const composed = extensions['com.figma.composedColor']
        const alias = extensions['com.figma.aliasData'] ?? composed?.colorArg?.alias
        variables.push({
          name: [...path, key].join('/'), scopes: extensions['com.figma.scopes'] ?? ['ALL_SCOPES'],
          ...(child.$description ? { description: child.$description } : {}),
          ...(alias ? { alias: { collection: alias.targetVariableSetName, name: alias.targetVariableName }, opacity: composed ? composed.opacityArg.value / 100 : 1 }
            : { hex: child.$value.hex, alpha: child.$value.alpha }),
          preview: child.$value.hex, previewAlpha: child.$value.alpha,
        })
      }
    }
    walk(file.document, [])
    collection.modes.push({ name: file.mode, variables })
  }
  return { format: TRANSFER_FORMAT, version: 1, project: { name: project.name, ...(meta.id ? { id: meta.id } : {}) }, collections }
}
