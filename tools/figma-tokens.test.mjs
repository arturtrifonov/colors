import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createFigmaTestApi } from './tests/figma-tokens-api.mjs';
import ts from 'typescript';
import { stylosSnapshot } from './stylos-snapshot.mjs';
import { createDraft, importChanges, addHue } from '../apps/colors/src/model.mjs';
import { createFigmaBundle, draftFromFigmaBundle } from '../apps/colors/src/figma-bundle.mjs';

const source = readFileSync(new URL('../apps/figma-tokens/code.ts', import.meta.url), 'utf8').split('// PLUGIN BOOTSTRAP')[0];
const compiled = ts.transpileModule(source + '\nglobalThis.testing = { validateBundle, buildPlan, preview, applyPlan, exportDraft, fingerprint, rgba, validateTransfer, buildTransferPlan, signature };', { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None } }).outputText;
const root = new URL('../', import.meta.url).pathname;
const snapshot = stylosSnapshot();
const clone = value => JSON.parse(JSON.stringify(value));
function harness(options) {
  const host = createFigmaTestApi(options);
  const context = vm.createContext({ figma: host.figma }); vm.runInContext(compiled, context);
  return { ...host, api: context.testing };
}
const newMapping = () => ({
  light: { collection: 'new:palette.light', mode: 'new:palette.light' },
  dark: { collection: 'new:palette.dark', mode: 'new:palette.dark' },
  roles: { collection: 'new:color', light: 'new:color.light', dark: 'new:color.dark' },
  includeRoles: true, allowRebind: false, allowOverwrite: false,
});
function existingMapping(state) {
  const target = name => { const c = state.collections.find(c => c.name === name); return { collection: c.id, mode: c.modes[0].modeId }; };
  const roles = state.collections.find(c => c.name === 'color');
  return { light: target('palette.light'), dark: target('palette.dark'), roles: { collection: roles.id, light: roles.modes[0].modeId, dark: roles.modes[1].modeId }, includeRoles: true, allowRebind: false, allowOverwrite: false };
}
const bundle = createFigmaBundle(snapshot, createDraft(snapshot));

test('Figma transfer includes the whole draft and new generated roles, without changing its source', () => {
  const draft = addHue(createDraft(snapshot), 'brand', 'indigo');
  draft['indigo/700'].light = '#554eff';
  const transfer = createFigmaBundle(snapshot, draft, { 'light:indigo/700': { space: 'oklch', lch: [55, 0.33, 276.1] } });
  const h = harness(); assert.doesNotThrow(() => h.api.validateBundle(transfer));
  assert.equal(transfer.roles.length, snapshot.roles.length + 11);
  assert.equal(transfer.basePalette['indigo/700'].light, snapshot.palette['indigo/700'].light);
  assert.deepEqual(importChanges(snapshot, draftFromFigmaBundle(snapshot, transfer)), draft);
  assert.throws(() => draftFromFigmaBundle(snapshot, { ...transfer, source: { ...transfer.source, fingerprint: 'stale' } }), /current Stylos source/);
  assert.throws(() => createFigmaBundle(snapshot, draft, { 'light:indigo/700': { space: 'oklch', lch: [50, 0.1, 180] } }), /coordinates and HEX preview disagree/);
  const invalid = clone(transfer); invalid.roles[0].ref.light = 'palette/missing/700';
  assert.throws(() => h.api.validateBundle(invalid), /Invalid reference/);
});

test('first import creates explicit collections, both modes and real aliases with opacity; a repeat creates nothing', async () => {
  const h = harness(); const p = h.api.buildPlan(bundle, newMapping(), h.state());
  assert.deepEqual(clone(p.errors), []); assert.equal(h.state().variables.length, 0);
  assert.equal(h.api.preview(p).createVariables, 288 * 2 + 320);
  assert.equal(h.api.preview(p).rows.length, 288 * 2 + 320 * 2, 'the review includes both modes, not just distinct variables');
  await h.api.applyPlan(p);
  assert.deepEqual(h.state().collections.map(c => c.name), ['palette.light', 'palette.dark', 'color']);
  const mapping = existingMapping(h.state());
  const primary = h.state().variables.find(v => v.name === 'surface/bold/primary/default');
  const lightTarget = h.state().variables.find(v => v.name === 'indigo/700' && v.variableCollectionId === mapping.light.collection);
  assert.equal(primary.valuesByMode[mapping.roles.light].id, lightTarget.id);
  const shadow = h.state().variables.find(v => v.name === 'shadow/primary');
  assert.equal(shadow.valuesByMode[mapping.roles.light].color.id, lightTarget.id);
  assert.equal(shadow.valuesByMode[mapping.roles.light].opacity, 4);
  const repeat = h.api.preview(h.api.buildPlan(bundle, mapping, h.state()));
  assert.equal(repeat.createVariables, 0); assert.equal(repeat.updateValues, 0); assert.equal(repeat.unchanged, 288 * 2 + 320 * 2);
});

test('updates preserve variable identities, unrelated variables and existing component references', async () => {
  const h = harness(); await h.api.applyPlan(h.api.buildPlan(bundle, newMapping(), h.state()));
  const mapping = existingMapping(h.state()); const palette = h.state().variables.find(v => v.name === 'indigo/700' && v.variableCollectionId === mapping.light.collection);
  const id = palette.id; const role = h.state().variables.find(v => v.name === 'surface/bold/primary/default'); const alias = clone(role.valuesByMode[mapping.roles.light]);
  const extra = h.figma.variables.createVariable('unrelated', h.state().collections[0], 'STRING'); extra.setValueForMode(mapping.light.mode, 'Keep me');
  const draft = createDraft(snapshot); draft['indigo/700'].light = '#123456';
  const plan = h.api.buildPlan(createFigmaBundle(snapshot, draft), mapping, h.state());
  const review = h.api.preview(plan);
  const affected = snapshot.roles.filter(role => (role.ref.light ?? role.ref.default) === 'palette/indigo/700').length;
  assert.equal(review.updateValues, 1);
  assert.equal(review.affectedRoles, affected);
  assert.equal(review.rows.filter(row => row.followsPalette).length, affected);
  assert(review.rows.filter(row => row.followsPalette).every(row => row.action === 'unchanged' && row.afterColor === '#123456'));
  assert.equal(review.rows.find(row => row.path === 'indigo/700' && row.theme === 'light').beforeColor, snapshot.palette['indigo/700'].light);
  assert.equal(plan.errors.length, 0); await h.api.applyPlan(plan);
  assert.equal(palette.id, id); assert.equal(palette.valuesByMode[mapping.light.mode].r, 0x12 / 255);
  assert.deepEqual(role.valuesByMode[mapping.roles.light], alias);
  assert.equal(extra.valuesByMode[mapping.light.mode], 'Keep me');
});

test('ambiguous names, wrong types, stale palette values and rebinding are visible conflicts; stale preview cannot write', async () => {
  const h = harness(); await h.api.applyPlan(h.api.buildPlan(bundle, newMapping(), h.state()));
  const mapping = existingMapping(h.state());
  const changed = h.state().variables.find(v => v.name === 'indigo/700' && v.variableCollectionId === mapping.light.collection);
  changed.valuesByMode[mapping.light.mode] = h.api.rgba('#123456');
  const conflict = h.api.buildPlan(bundle, mapping, h.state()); assert(conflict.errors.some(e => /changed in Figma/.test(e)));
  assert.equal(h.api.buildPlan(bundle, { ...mapping, allowOverwrite: true }, h.state()).errors.length, 0);
  const role = h.state().variables.find(v => v.name === 'text/base'); role.valuesByMode[mapping.roles.light] = h.api.rgba('#ffffff');
  assert(h.api.buildPlan(bundle, mapping, h.state()).errors.some(e => /existing binding would change/.test(e)));
  const ready = h.api.buildPlan(bundle, { ...mapping, allowOverwrite: true, allowRebind: true }, h.state());
  const writes = h.getWrites(); changed.valuesByMode[mapping.light.mode] = h.api.rgba('#abcdef');
  await assert.rejects(h.api.applyPlan(ready), /changed after preview/); assert.equal(h.getWrites(), writes);
  const duplicate = h.figma.variables.createVariable('indigo/700', h.state().collections[0], 'FLOAT');
  assert(h.api.buildPlan(bundle, mapping, h.state()).errors.some(e => /duplicate names/.test(e)));
  duplicate.remove(); changed.resolvedType = 'FLOAT';
  assert(h.api.buildPlan(bundle, mapping, h.state()).errors.some(e => /expected an editable COLOR/.test(e)));
});

test('unsupported modes and failed writes roll back created data; existing values are restored', async () => {
  for (const options of [{ maxModes: 1 }, { failWriteAt: 600 }]) {
    const h = harness(options); const before = h.api.fingerprint(h.state());
    await assert.rejects(h.api.applyPlan(h.api.buildPlan(bundle, newMapping(), h.state())), /rolled back/);
    assert.equal(h.api.fingerprint(h.state()), before);
  }
  const h = harness({ failWriteAt: 3 });
  const c = h.figma.variables.createVariableCollection('Existing'); c.renameMode(c.defaultModeId, 'palette.light');
  const v = h.figma.variables.createVariable('slate/25', c, 'COLOR'); v.setValueForMode(c.defaultModeId, h.api.rgba(snapshot.palette['slate/25'].light));
  const mapping = newMapping(); mapping.light = { collection: c.id, mode: c.defaultModeId }; mapping.includeRoles = false;
  const draft = createDraft(snapshot); draft['slate/25'].light = '#123456';
  const before = h.api.fingerprint(h.state());
  await assert.rejects(h.api.applyPlan(h.api.buildPlan(createFigmaBundle(snapshot, draft), mapping, h.state())), /rolled back/);
  assert.equal(h.api.fingerprint(h.state()), before);
});

test('a palette edited in Figma returns to the editor as a source-checked draft in both themes', async () => {
  const h = harness(); await h.api.applyPlan(h.api.buildPlan(bundle, newMapping(), h.state()));
  const mapping = existingMapping(h.state());
  for (const [theme, value] of [['light','#123456'],['dark','#abcdef']]) {
    const v = h.state().variables.find(v => v.name === 'indigo/700' && v.variableCollectionId === mapping[theme].collection);
    v.setValueForMode(mapping[theme].mode, h.api.rgba(value));
  }
  const patch = clone(await h.api.exportDraft(bundle, mapping));
  const restored = importChanges(snapshot, patch);
  assert.equal(restored['indigo/700'].light, '#123456'); assert.equal(restored['indigo/700'].dark, '#abcdef');
  assert.equal(patch.changes.length, 2); assert.deepEqual(patch.coordinates, {});
  const v = h.state().variables.find(v => v.name === 'indigo/700'); v.valuesByMode[mapping.light.mode].a = 0.5;
  await assert.rejects(h.api.exportDraft(bundle, mapping), /opaque literal colors/);
});


function boot({ relaunchUnavailable = false, onShow } = {}) {
  const host = createFigmaTestApi(); const messages = [], sizes = [];
  host.figma.ui = { postMessage(message) { messages.push(clone(message)); }, resize(width, height) { sizes.push({ width, height }); } };
  host.figma.root = { setRelaunchData() { if (relaunchUnavailable) throw new Error('not implemented'); } };
  host.figma.showUI = () => onShow?.(host.figma);
  const fullSource = readFileSync(new URL('../apps/figma-tokens/code.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(fullSource, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None } }).outputText;
  vm.runInNewContext(code, { figma: host.figma, __html__: '<html></html>' });
  return { ...host, messages, sizes };
}

test('the real entrypoint registers messages before opening UI and survives missing relaunch support', async () => {
  let initialized;
  const host = boot({ relaunchUnavailable: true, onShow(figma) {
    assert.equal(typeof figma.ui.onmessage, 'function');
    initialized = figma.ui.onmessage({ type: 'init', requestId: 0 });
  } });
  await initialized;
  assert.deepEqual(host.messages.map(message => message.type), ['collections', 'ready', 'idle']);
  assert(host.messages.every(message => message.requestId === 0));
  assert.equal(host.getWrites(), 0);
});

test('load, preview, apply and export complete through the real correlated UI message handler', async () => {
  const host = boot(); const handle = host.figma.ui.onmessage;
  await handle({ type: 'load', requestId: 1, text: JSON.stringify(bundle) });
  assert(host.messages.some(message => message.type === 'loaded' && message.requestId === 1));
  await handle({ type: 'preview', requestId: 2, mapping: newMapping() });
  const preview = host.messages.find(message => message.type === 'preview');
  assert.equal(preview.createVariables, 896); assert.equal(preview.requestId, 2);
  await handle({ type: 'apply', requestId: 3, reviewId: preview.reviewId });
  assert(host.messages.some(message => message.type === 'applied' && message.requestId === 3));
  const applied = host.messages.find(message => message.type === 'applied');
  assert.equal(applied.createVariables, preview.createVariables);
  assert.equal(applied.updateValues, preview.updateValues);
  assert.deepEqual(applied.rows, preview.rows, 'the success view retains the exact applied before/after report');
  await handle({ type: 'export', requestId: 4, mapping: existingMapping(host.state()) });
  const download = host.messages.find(message => message.type === 'download');
  assert.equal(download.requestId, 4); assert.deepEqual(importChanges(snapshot, JSON.parse(download.text)), snapshot.palette);
  await handle({ type: 'resize', height: 99999 }); assert.deepEqual(host.sizes.at(-1), { width: 560, height: 720 });
});

test('failed loads release the busy state and cannot reuse a previous import plan', async () => {
  const host = boot(); const handle = host.figma.ui.onmessage;
  await handle({ type: 'load', requestId: 1, text: JSON.stringify(bundle) });
  await handle({ type: 'preview', requestId: 2, mapping: newMapping() });
  await handle({ type: 'load', requestId: 3, text: '{broken JSON' });
  assert(host.messages.some(message => message.type === 'error' && message.requestId === 3));
  assert.equal(host.messages.at(-1).type, 'idle');
  await handle({ type: 'apply', requestId: 4, reviewId: 1 });
  assert(host.messages.some(message => message.type === 'error' && message.requestId === 4));
  assert.equal(host.getWrites(), 0);
  await handle({ type: 'load', requestId: 5, text: JSON.stringify(bundle) });
  assert(host.messages.some(message => message.type === 'loaded' && message.requestId === 5));
});

// ---- Any Colors project, by its published transfer (PLAN.md §6) ----
const { createFigmaTransfer } = await import('../apps/colors/src/figma-transfer.mjs');
const { importProject } = await import('../apps/colors/src/import/build.mjs');
const { SAMPLES } = await import('./lib/colors-import-samples.mjs');
const { setColor } = await import('../apps/colors/src/project.mjs');
const project = importProject(SAMPLES['library-consumer']()).project;
const options = (extra = {}) => ({ allowOverwrite: false, allowRebind: false, ...extra });
const named = (h, collection, name) => {
  const c = h.state().collections.find(item => item.name === collection);
  return h.state().variables.find(v => v.variableCollectionId === c.id && v.name === name);
};

test('a project transfer creates its collections and modes by name, with aliases, opacity and scopes; a repeat is unchanged', async () => {
  const transfer = createFigmaTransfer(project);
  const h = harness();
  assert.doesNotThrow(() => h.api.validateTransfer(transfer));
  const plan = h.api.buildTransferPlan(transfer, options(), h.state());
  assert.deepEqual(clone(plan.errors), []);
  await h.api.applyPlan(plan);
  assert.deepEqual(h.state().collections.map(c => [c.name, c.modes.map(m => m.name)]), project.figma.collections.map(c => [c.name, Object.values(c.modes)]));
  const canvas = named(h, 'collection-3', 'app/background/canvas');
  const light = h.state().collections.find(c => c.name === 'collection-3').modes.find(m => m.name === 'Light Mode').modeId;
  assert.equal(canvas.valuesByMode[light].id, named(h, 'palette.light', 'zinc/100').id, 'a role is an alias into its palette collection');
  assert.deepEqual(canvas.scopes, ['FRAME_FILL'], 'a background fills frames');
  assert.equal(canvas.description, 'Window background.');
  const again = h.api.preview(h.api.buildTransferPlan(transfer, options(), h.state()));
  assert.deepEqual([again.createVariables, again.updateValues, again.errors.length], [0, 0, 0]);
});

test('an edit in Colors updates; an edit made in Figma since is a conflict until overwrite is chosen', async () => {
  const h = harness();
  await h.api.applyPlan(h.api.buildTransferPlan(createFigmaTransfer(project), options(), h.state()));
  const edited = setColor(project, 'zinc/100', 'light', '#ababab');
  const update = h.api.buildTransferPlan(createFigmaTransfer(edited), options(), h.state());
  assert.deepEqual(clone(update.errors), []);
  assert.equal(h.api.preview(update).updateValues, 1);
  const zinc = named(h, 'palette.light', 'zinc/100');
  const mode = Object.keys(zinc.valuesByMode)[0];
  zinc.valuesByMode[mode] = { r: 1, g: 0, b: 0, a: 1 };
  const conflict = h.api.buildTransferPlan(createFigmaTransfer(edited), options(), h.state());
  assert.deepEqual(clone(conflict.errors), ['palette.light/zinc/100 (palette.light): changed in Figma since Colors last wrote it. Review it, then enable overwrite.']);
  assert.deepEqual(clone(h.api.buildTransferPlan(createFigmaTransfer(edited), options({ allowOverwrite: true }), h.state()).errors), []);
});

test('values Colors did not write: equal ones are taken over, different ones are conflicts', async () => {
  const transfer = createFigmaTransfer(project);
  const h = harness();
  const palette = h.figma.variables.createVariableCollection('palette.light');
  palette.renameMode(palette.defaultModeId, 'palette.light');
  const zinc = h.figma.variables.createVariable('zinc/100', palette, 'COLOR');
  zinc.valuesByMode[palette.defaultModeId] = h.api.rgba(project.palette.colors['zinc/100'].values.light);
  const zinc50 = h.figma.variables.createVariable('zinc/50', palette, 'COLOR');
  zinc50.valuesByMode[palette.defaultModeId] = { r: 0, g: 0, b: 0, a: 1 };
  const plan = h.api.buildTransferPlan(transfer, options(), h.state());
  assert.deepEqual(clone(plan.errors), ['palette.light/zinc/50 (palette.light): differs, and Colors did not write it. Review it, then enable overwrite.']);
  const taken = h.api.buildTransferPlan(transfer, options({ allowOverwrite: true }), h.state());
  await h.api.applyPlan(taken);
  assert.equal(JSON.parse(zinc.getPluginData('colors.written'))[palette.defaultModeId], h.api.signature(zinc.valuesByMode[palette.defaultModeId]), 'an unchanged value is marked too');
  assert.deepEqual(clone(h.api.buildTransferPlan(transfer, options(), h.state()).errors), []);
});

test('a transfer that cannot be applied is refused before any plan', () => {
  const h = harness();
  const transfer = createFigmaTransfer(project);
  const broken = clone(transfer); broken.collections[2].modes[0].variables[0].alias = { collection: 'palette.light', name: 'missing/1' };
  assert.throws(() => h.api.validateTransfer(broken), /does not hold/);
  const uneven = clone(transfer); uneven.collections[2].modes[1].variables.pop();
  assert.throws(() => h.api.validateTransfer(uneven), /same variables/);
  assert.throws(() => h.api.validateTransfer({ format: 'stylos-figma-colors' }), /not a Colors project transfer/);
});

test('a file that already matches a project is taken over: Apply only marks it, and a later Colors edit is no conflict', async () => {
  const transfer = createFigmaTransfer(project);
  const h = harness();
  await h.api.applyPlan(h.api.buildTransferPlan(transfer, options(), h.state()));
  for (const variable of h.state().variables) variable.setPluginData('colors.written', ''); // as after Figma's native import
  const plan = h.api.buildTransferPlan(transfer, options(), h.state());
  const shown = h.api.preview(plan);
  assert.deepEqual([shown.createVariables, shown.updateValues, shown.errors.length], [0, 0, 0]);
  assert.equal(shown.takeOver, shown.unchanged, 'every matching value is offered to take over');
  const writes = h.getWrites();
  await h.api.applyPlan(plan);
  assert.equal(h.getWrites(), writes, 'taking over writes no value');
  assert.equal(h.api.preview(h.api.buildTransferPlan(transfer, options(), h.state())).takeOver, 0);
  const edited = setColor(project, 'zinc/100', 'light', '#ababab');
  assert.deepEqual(clone(h.api.buildTransferPlan(createFigmaTransfer(edited), options(), h.state()).errors), []);
});
