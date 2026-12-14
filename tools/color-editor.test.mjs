import test from 'node:test';
import assert from 'node:assert/strict';
import { stylosSnapshot } from './stylos-snapshot.mjs';
import { projectCoordinate, validateProjections } from '../apps/colors/src/projection.mjs';
import { oklch, cielch } from '../apps/colors/src/huetone/shared/colorFuncs/colorModels.mjs';
import { rgb2xyz } from '../apps/colors/src/huetone/shared/colorFuncs/utils.mjs';
import { createDraft, exportChanges, importChanges, importAssignments, resolveRole, colorCss, addHue, addStep, withDraftRoles, assignRole, assignScale, scaleRef, noAssignments } from '../apps/colors/src/model.mjs';
import { createFigmaBundle, draftFromFigmaBundle } from '../apps/colors/src/figma-bundle.mjs';

// The editor's model, history and role grouping, on the pinned Stylos snapshot.
// Moved from Stylos's color-editor.test.mjs, which keeps the tests of its review.
const snapshot = stylosSnapshot();

test('stale or malformed changes cannot partially apply or remove tokens', () => {
  const draft = createDraft(snapshot);
  draft['slate/25'].dark = '#123456';
  const patch = exportChanges(snapshot, draft);
  assert.throws(() => importChanges(snapshot, { ...patch, base: 'old' }), /source tokens have changed/);
  for (const change of [
    { ...patch.changes[0], path: 'palette/new/25' },
    { ...patch.changes[0], path: 'palette/__proto__' },
    { ...patch.changes[0], mode: 'default' },
    { ...patch.changes[0], before: '#ffffff' },
    { ...patch.changes[0], after: 'red' },
  ]) assert.throws(() => importChanges(snapshot, { ...patch, changes: [...patch.changes, change] }));
  assert.throws(() => importChanges(snapshot, { ...patch, changes: [...patch.changes, ...patch.changes] }), /Duplicate/);
  delete draft['slate/25'];
  assert.throws(() => exportChanges(snapshot, draft), /preserve every/);
  assert.notEqual(snapshot.palette['slate/25'].dark, '#123456');
});

test('version-one browser drafts remain readable after the editing format is extended', () => {
  const input = { format: 'stylos-color-changes', version: 1, base: snapshot.fingerprint, changes: [
    { path: 'palette/indigo/700', mode: 'dark', before: snapshot.palette['indigo/700'].dark, after: '#123456' },
  ] };
  assert.equal(importChanges(snapshot, input)['indigo/700'].dark, '#123456');
});

test('undo restores structure and original coordinates across gamut correction and reset', async () => {
  const { createHistory, recordHistory, undoHistory, redoHistory } = await import('../apps/colors/src/history.mjs');
  const source = { palette: createDraft(snapshot), coordinates: {} };
  const added = { palette: addHue(source.palette, 'brand', 'indigo'), coordinates: {} };
  const point = { palette: { ...added.palette, 'brand/700': { ...added.palette['brand/700'], light: '#123456' } }, coordinates: { 'light:brand/700': { space: 'oklch', lch: [0.5, 0.4, 300] } } };
  const displayable = { palette: point.palette, coordinates: {} };
  let history = createHistory(source);
  for (const state of [added, point, displayable, source]) history = recordHistory(history, state);
  assert.deepEqual(history.present, source);
  history = undoHistory(history);
  assert.deepEqual(history.present, displayable);
  history = undoHistory(history);
  assert.deepEqual(history.present, point);
  assert.deepEqual(redoHistory(history).present, displayable);
  history = undoHistory(undoHistory(history));
  assert.deepEqual(history.present, source);
  assert.equal('brand/700' in history.present.palette, false);
  assert.deepEqual(redoHistory(history).present, added);
});

test('one continuous input edit has one undo, later actions branch and restored drafts retain a source undo', async () => {
  const { createHistory, recordHistory, undoHistory, redoHistory } = await import('../apps/colors/src/history.mjs');
  const source = { palette: createDraft(snapshot), coordinates: {} };
  const changed = value => ({ palette: { ...source.palette, 'indigo/700': { ...source.palette['indigo/700'], light: value } }, coordinates: {} });
  let history = createHistory(source);
  for (const value of ['#123456', '#234567', '#345678']) history = recordHistory(history, changed(value), 'gesture-1');
  assert.equal(history.past.length, 1);
  assert.deepEqual(undoHistory(history).present, source);
  assert.deepEqual(redoHistory(undoHistory(history)).present, changed('#345678'));
  history = recordHistory(undoHistory(history), changed('#abcdef'), 'gesture-2');
  assert.equal(history.future.length, 0);
  assert.equal(recordHistory(history, history.present), history);
  assert.deepEqual(undoHistory(createHistory(changed('#123456'), source)).present, source);
  for (let index = 1; index < 80; index++) history = recordHistory(history, changed(`#${index.toString(16).padStart(6, '0')}`));
  assert.equal(history.past.length, 60);
});

test('semantic and special roles retain the full hierarchy with aligned state order and filtering', async () => {
  const { groupRoles } = await import('../apps/colors/src/role-groups.mjs');
  const ROLE_STATES = ['default', 'hover', 'active', 'disabled'];
  const flatten = groups => groups.flatMap(area => area.sections.flatMap(section => section.families.flatMap(family => family.roles)));
  for (const special of [false, true]) {
    const grouped = groupRoles(snapshot.roles, special);
    assert.deepEqual(flatten(grouped).map(role => role.path).sort(), snapshot.roles.filter(role => Boolean(role.generated) === special).map(role => role.path).sort());
    const bold = grouped.find(area => area.area === 'surface').sections.find(section => section.name === 'bold');
    const family = bold.families.find(family => family.name === (special ? 'indigo' : 'base'));
    assert.deepEqual(family.roles.map(role => role.path.split('/').at(-1)), ROLE_STATES);
    assert.deepEqual(family.states, ROLE_STATES, 'a Stylos surface family is a row with a column per state');
    assert.equal(grouped.find(area => area.area === 'text')?.sections[0].families[0].states ?? null, null, 'text roles are no row');
  }
  const hover = groupRoles(snapshot.roles, false, 'surface/bold/base/hover');
  assert.equal(hover[0].sections[0].families[0].name, 'base');
  assert.deepEqual(flatten(hover).map(role => role.path), ['surface/bold/base/hover']);
  const project = withDraftRoles(snapshot, addHue(createDraft(snapshot), 'brand', 'indigo'));
  assert.equal(flatten(groupRoles(project.roles, true, 'special/brand')).length, 11);
  assert.deepEqual(groupRoles(snapshot.roles, false, 'absent'), []);
});


test('shared gamut projection round-trips every source colour in OKLCH and CIELCH', () => {
  for (const values of Object.values(snapshot.palette)) for (const hex of Object.values(values)) {
    const rgb = hex.slice(1).match(/../g).map(channel => parseInt(channel, 16) / 255);
    for (const model of [oklch, cielch]) {
      const point = { space: model.name, lch: model.xyz2lch(rgb2xyz(rgb)) };
      assert.equal(projectCoordinate(point).hex, hex, `${model.name}: ${hex}`);
    }
  }
  assert.deepEqual(projectCoordinate({ space: 'oklch', lch: [55, 0.33, 276.1] }), { hex: '#554eff', displayable: false });
  assert.throws(() => validateProjections(snapshot.palette, { 'light:indigo/700': { space: 'oklch', lch: [55, 0.33, 276.1] } }), /coordinates and HEX preview disagree/);
});

test('a semantic role is reassigned per theme, survives a round trip and returns to source', () => {
  const draft = createDraft(snapshot);
  const source = snapshot.roles.find(role => role.path === 'text/base');
  const sourceDark = source.ref.dark ?? source.ref.default;
  const assignments = assignRole(snapshot, noAssignments(), 'text/base', 'light', 'palette/indigo/700');
  const project = withDraftRoles(snapshot, draft, assignments);
  assert.equal(resolveRole(project, draft, 'text/base', 'light').value, draft['indigo/700'].light);
  assert.equal(resolveRole(project, draft, 'text/base', 'dark').ref, sourceDark);
  const patch = JSON.parse(JSON.stringify(exportChanges(snapshot, draft, {}, assignments)));
  assert.equal(patch.version, 3);
  assert.deepEqual(patch.roles.map(change => [change.path, change.mode, change.after]), [['text/base', 'light', 'palette/indigo/700']]);
  assert.deepEqual(importAssignments(snapshot, patch, importChanges(snapshot, patch)), assignments);
  const back = assignRole(snapshot, assignments, 'text/base', 'light', source.ref.light ?? source.ref.default);
  assert.deepEqual(back, noAssignments());
});

test('a role binding that does not hold is refused as a whole', () => {
  const draft = createDraft(snapshot);
  const patch = exportChanges(snapshot, draft, {}, assignRole(snapshot, noAssignments(), 'text/base', 'light', 'palette/indigo/700'));
  const [change] = patch.roles;
  for (const roles of [
    [{ ...change, path: 'text/absent' }],
    [{ ...change, path: 'text/special/indigo' }],
    [{ ...change, mode: 'default' }],
    [{ ...change, before: 'palette/slate/25' }],
    [{ ...change, after: 'palette/indigo/1' }],
    [{ ...change, after: '#123456' }],
    [change, change],
  ]) assert.throws(() => importAssignments(snapshot, { ...patch, roles }, draft));
  assert.throws(() => exportChanges(snapshot, draft, {}, assignRole(snapshot, noAssignments(), 'text/base', 'light', 'palette/brand/700')), /needs a palette step/);
});

test('one scale edit moves its role in every hue, new hues included', () => {
  const template = 'text/special/{hue}';
  const draft = addHue(createDraft(snapshot), 'brand', 'indigo');
  const assignments = assignScale(snapshot, noAssignments(), template, 'light', 'palette/{hue}/800');
  assert.equal(scaleRef(snapshot, assignments, template, 'light'), 'palette/{hue}/800');
  const project = withDraftRoles(snapshot, draft, assignments);
  for (const hue of ['indigo', 'slate', 'brand']) {
    assert.equal(resolveRole(project, draft, `text/special/${hue}`, 'light').ref, `palette/${hue}/800`);
    assert.equal(resolveRole(project, draft, `text/special/${hue}`, 'dark').ref, `palette/${hue}/800`);
  }
  assert.equal(resolveRole(project, draft, 'border/special/indigo', 'light').ref, 'palette/indigo/700');
  const patch = JSON.parse(JSON.stringify(exportChanges(snapshot, draft, {}, assignments)));
  assert.deepEqual(importAssignments(snapshot, patch, importChanges(snapshot, patch)), assignments);
});

test('a scale step keeps its hue and exists in every hue; only disabled drops the hue', () => {
  const draft = createDraft(snapshot);
  const scale = (template, ref) => assignScale(snapshot, noAssignments(), template, 'light', ref);
  assert.throws(() => exportChanges(snapshot, draft, {}, scale('text/special/{hue}', 'palette/slate/700')), /own hue/);
  assert.throws(() => exportChanges(snapshot, draft, {}, scale('text/special/{hue}', 'palette/{hue}/750')), /does not have/);
  assert.throws(() => assignScale(snapshot, noAssignments(), 'text/absent/{hue}', 'light', 'palette/{hue}/700'), /Unknown special scale/);
  const disabled = scale('surface/bold/special/{hue}/disabled', 'palette/indigo/100');
  assert.equal(exportChanges(snapshot, draft, {}, disabled).scale.length, 1);
});

test('a transfer carries role and scale edits and opens as the same draft', () => {
  const draft = createDraft(snapshot);
  let assignments = assignRole(snapshot, noAssignments(), 'text/base', 'light', 'palette/indigo/700');
  assignments = assignScale(snapshot, assignments, 'border/special/{hue}', 'dark', 'palette/{hue}/900');
  const bundle = JSON.parse(JSON.stringify(createFigmaBundle(snapshot, draft, {}, assignments)));
  assert.equal(bundle.roles.find(role => role.path === 'text/base').ref.light, 'palette/indigo/700');
  assert.equal(bundle.roles.find(role => role.path === 'border/special/indigo').ref.dark, 'palette/indigo/900');
  const patch = draftFromFigmaBundle(snapshot, bundle);
  assert.deepEqual(importAssignments(snapshot, patch, importChanges(snapshot, patch)), assignments);
});

test('the role tree groups any project by path: namespaces skipped, state words as columns', async () => {
  const { groupRoles } = await import('../apps/colors/src/role-groups.mjs');
  const roles = ['app/action/primary/default', 'app/action/primary/hover', 'app/action/primary/pressed', 'app/action/secondary/default',
    'app/action/secondary/disabled', 'app/status/danger/bg', 'app/status/danger/fg', 'app/fg/default', 'app/fg/muted']
    .map(path => ({ path, generated: null }));
  const tree = groupRoles(roles, false);
  assert.deepEqual(tree.map(area => area.area), ['action', 'status', 'fg'], 'app/ is a namespace, not an area');
  const [action] = tree[0].sections;
  assert.deepEqual(action.states, ['default', 'hover', 'pressed', 'disabled']);
  assert.deepEqual(action.families.map(family => [family.name, family.roles.map(role => role.path.split('/').at(-1))]),
    [['primary', ['default', 'hover', 'pressed']], ['secondary', ['default', 'disabled']]]);
  assert.equal(tree[1].sections[0].families[0].states, null, 'bg and fg are not states');
  assert.deepEqual(tree[2].sections[0].families[0].states, null, 'default and muted: one state word is no row');
});
