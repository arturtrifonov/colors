// An empty project (PLAN.md §5): what New project starts from. Two themes, one
// neutral ramp of eleven steps built in OKLCH and shared by both, no roles.
// A project needs a colour to be edited, so empty means a palette to begin with.

import { forceIntoGamut, srgb2hex, xyz2rgb } from './huetone/shared/colorFuncs/utils.mjs'
import { oklch } from './huetone/shared/colorFuncs/colorModels.mjs'
import { FORMAT, SHARED, VERSION, assertValid } from './project.mjs'

/** @typedef {import('./project.mjs').Project} Project */

export const NEUTRAL_STEPS = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950']

/** @param {string} name @returns {Project} */
export function emptyProject(name) {
  const title = name.trim()
  if (!title) throw new Error('A project needs a name.')
  const colors = Object.fromEntries(NEUTRAL_STEPS.map((step, i) => {
    // Lightness from 97 down to 17 in even steps; no chroma.
    const lch = /** @type {[number, number, number]} */ ([97 - i * 8, 0, 0])
    const hex = srgb2hex(forceIntoGamut(lch, value => xyz2rgb(oklch.lch2xyz(value))))
    return [`neutral/${step}`, { values: { [SHARED]: hex.toLowerCase() } }]
  }))
  return assertValid({
    format: FORMAT, version: VERSION, name: title,
    themes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }],
    palette: { themed: false, groups: [{ id: 'neutral', kind: 'ramp', members: NEUTRAL_STEPS.map(step => `neutral/${step}`) }], colors },
    roles: {},
    rules: [],
  })
}
