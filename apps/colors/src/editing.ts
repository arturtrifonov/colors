import { colorSpaces } from './huetone/shared/colorFuncs'
import { oklch, cielch } from './huetone/shared/colorFuncs/colorModels'
import { sycledLerp } from './huetone/shared/interpolation'
import { spaceName } from './huetone/shared/types'
import type { LCH } from './huetone/shared/types'
import { colorValue, groupById, lastSegment, valueKey } from './project.mjs'
import type { Coordinate, Project } from './project.mjs'

const models = { oklch, cielch }

/** @returns the stored LCH point of a colour in a theme, if it has one. */
export function coordinateOf(project: Project, path: string, theme: string): Coordinate | null {
  return project.palette.colors[path]?.coordinates?.[valueKey(project, theme)] ?? null
}

export function editorColor(project: Project, path: string, theme: string, space: spaceName) {
  const hex = colorValue(project, path, theme)!
  const point = coordinateOf(project, path, theme)
  if (!point) return colorSpaces[space].hex2color(hex)!
  const lch = point.space === space ? point.lch : models[space].xyz2lch(models[point.space].lch2xyz(point.lch))
  const color = colorSpaces[space].lch2color(lch as LCH)
  // Changing the graph's space must not change its stored sRGB projection.
  return { ...color, hex }
}

export function outsideSrgb(project: Project, path: string, theme: string) {
  const point = coordinateOf(project, path, theme)
  return Boolean(point && !colorSpaces[point.space].lch2color(point.lch as LCH).within_sRGB)
}

export { validateProjections } from './projection.mjs'

/** A new step's colour, between its neighbours in the group's order. */
export function interpolatedStep(project: Project, group: string, step: string, theme: string, space: spaceName) {
  const paths = groupById(project, group)!.members
  const value = Number(step)
  const before = [...paths].reverse().find(path => Number(lastSegment(path)) < value) ?? paths[0]
  const after = paths.find(path => Number(lastSegment(path)) > value) ?? paths[paths.length - 1]
  if (before === after) return colorValue(project, before, theme)!
  const a = editorColor(project, before, theme, space)
  const b = editorColor(project, after, theme, space)
  const t = (value - Number(lastSegment(before))) / (Number(lastSegment(after)) - Number(lastSegment(before)))
  const lch: LCH = [a.l + (b.l - a.l) * t, a.c + (b.c - a.c) * t, sycledLerp(a.h, b.h, t, 360)]
  return colorSpaces[space].lch2color(lch).hex
}
