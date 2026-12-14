#!/usr/bin/env node
// The Stylos project's snapshot. Stylos publishes it, built from its canonical
// tokens; Colors fetches it when it is built, so neither the editor nor the
// server depends on the Stylos site while they run. Tests read a pinned copy.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFigmaBundle } from '../apps/colors/src/figma-bundle.mjs';

export const STYLOS_SNAPSHOT = 'https://stylos.arturtrifonov.com/colors/stylos.json';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** A snapshot as Colors reads it, or an error that says what is wrong. */
export function checkSnapshot(snapshot) {
  if (snapshot?.schemaVersion !== 1 || !snapshot.palette || !Array.isArray(snapshot.roles) || typeof snapshot.fingerprint !== 'string') {
    throw new Error('This is not a Stylos colour snapshot of schema version 1.');
  }
  return snapshot;
}

/** The pinned copy the tests run against: `npm run stylos:pin` refreshes it. */
export function stylosSnapshot() {
  return checkSnapshot(JSON.parse(readFileSync(path.join(root, 'tools/fixtures/stylos.json'), 'utf8')));
}

/** Write the snapshot and the canonical transfer beside the editor. */
export function writeColorsData(snapshot, out = path.join(root, 'apps/colors/public')) {
  checkSnapshot(snapshot);
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'stylos.json'), JSON.stringify(snapshot, null, 2) + '\n');
  writeFileSync(path.join(out, 'stylos-colors.figma.json'), JSON.stringify(createFigmaBundle(snapshot, snapshot.palette), null, 2) + '\n');
  cpSync(path.join(root, 'apps/colors/LICENSE.huetone'), path.join(out, 'LICENSE.huetone.txt'));
  return snapshot;
}

export async function fetchStylosSnapshot(url = process.env.STYLOS_SNAPSHOT ?? STYLOS_SNAPSHOT) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The Stylos snapshot could not be fetched from ${url} (${response.status}).`);
  return checkSnapshot(await response.json());
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode] = process.argv.slice(2);
  if (mode === '--pinned') {
    // Offline: the editor runs on the pinned copy.
    const snapshot = writeColorsData(stylosSnapshot());
    console.log(`Stylos snapshot (pinned) ${snapshot.version}, ${Object.keys(snapshot.palette).length} palette tokens.`);
  } else if (mode === '--pin') {
    const snapshot = await fetchStylosSnapshot();
    writeFileSync(path.join(root, 'tools/fixtures/stylos.json'), JSON.stringify(snapshot, null, 2) + '\n');
    console.log(`Pinned the Stylos snapshot ${snapshot.version} (${snapshot.fingerprint.slice(0, 12)}).`);
  } else {
    const snapshot = writeColorsData(await fetchStylosSnapshot());
    console.log(`Stylos snapshot ${snapshot.version}, ${Object.keys(snapshot.palette).length} palette tokens × 2 modes, ${snapshot.roles.length} roles.`);
  }
}
