import { mkdirSync, readFileSync, writeFileSync, renameSync, openSync, fsyncSync, closeSync, rmSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { importAssignments, importChanges, exportChanges, createDraft } from '../colors/src/model.mjs';
import { validateProjections } from '../colors/src/projection.mjs';
import { createFigmaBundle } from '../colors/src/figma-bundle.mjs';
import { assertValid } from '../colors/src/project.mjs';
import { projectFromSnapshot, projectFromStylosChanges, stylosChangesFromProject } from '../colors/src/stylos-project.mjs';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** The project the Stylos records live in (PLAN.md §4.4, step 2). */
export const STYLOS = 'stylos';
const ID = /^(stylos|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const REVISION = /^(0|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const STALE = 'The Stylos colors need review against the new canonical source.';

// One server process owns the volume. Synchronous compare/write keeps revisions
// atomic across concurrent requests; rename publishes each durable JSON record.
//
// Layout: projects/<id>/project.json holds the last saved revision and the
// draft; projects/<id>/history/<revision>.json every saved revision;
// projects/<id>/published.json the published one. The Stylos records of the
// single-instance server (working.json, published.json, history/) are read once
// into the `stylos` project and left in place.
export function createStore(directory, snapshot) {
  mkdirSync(path.join(directory, 'projects'), { recursive: true, mode: 0o700 });
  const read = name => {
    try { return JSON.parse(readFileSync(path.join(directory, name + '.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  };
  function write(name, value) {
    const target = path.join(directory, name + '.json');
    mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    const temporary = path.join(path.dirname(target), '.' + randomUUID() + '.tmp');
    try {
      writeFileSync(temporary, JSON.stringify(value) + '\n', { mode: 0o600, flag: 'wx' });
      const file = openSync(temporary, 'r'); try { fsyncSync(file); } finally { closeSync(file); }
      renameSync(temporary, target);
      const folder = openSync(path.dirname(target), 'r'); try { fsyncSync(folder); } finally { closeSync(folder); }
    } finally { rmSync(temporary, { force: true }); }
  }
  const folder = id => 'projects/' + id;

  // ---- The Stylos draft format, as the single-instance server checked it ----
  function normalize(draft) {
    if (!draft || !Array.isArray(draft.changes) || draft.changes.length > 10000 || Object.keys(draft.coordinates ?? {}).length > 10000 ||
        (draft.roles ?? []).length > 10000 || (draft.scale ?? []).length > 10000) throw new HttpError(400, 'Invalid or oversized color draft.');
    try {
      const palette = importChanges(snapshot, draft);
      if (Object.keys(palette).length > 5000) throw new Error('The palette is too large.');
      validateProjections(palette, draft.coordinates ?? {});
      return exportChanges(snapshot, palette, draft.coordinates ?? {}, importAssignments(snapshot, draft, palette));
    } catch (error) { throw new HttpError(400, error.message); }
  }
  /** A Stylos project as its draft against the current tokens; a project made from older tokens needs review. */
  function stylosDraft(project) {
    if (project.source?.fingerprint !== snapshot.fingerprint) throw new HttpError(409, STALE);
    try { return normalize(stylosChangesFromProject(snapshot, project)); }
    catch (error) { throw error instanceof HttpError ? error : new HttpError(400, error.message); }
  }

  // ---- Projects ----
  function check(id, project) {
    if (!project || typeof project !== 'object' || Array.isArray(project)) throw new HttpError(400, 'Send a Colors project.');
    try {
      assertValid(project);
      if (typeof project.name !== 'string' || !project.name.trim() || project.name.length > 200) throw new Error('A project needs a name of at most 200 characters.');
      if (Object.keys(project.palette.colors).length > 5000 || Object.keys(project.roles).length > 10000) throw new Error('The project is too large.');
    } catch (error) { throw new HttpError(400, error.message); }
    // The Stylos project must stay a Stylos draft: the plugin and colors:review read it so.
    if (id === STYLOS) stylosDraft(project);
    return project;
  }
  function compare(record, expected) {
    if (!expected) throw new HttpError(428, 'Open the saved project before changing it.');
    if (record.revision !== expected) throw new HttpError(409, 'This project was saved elsewhere since it was opened. Open it again before saving.');
  }
  function revise(record, saved, subject) {
    const next = { ...record, name: saved.name, revision: randomUUID(), sequence: record.sequence + 1, updatedAt: new Date().toISOString(), subject, saved, draft: null, stale: undefined };
    // The Stylos working copy is also kept as the draft the plugin's routes answer with, so it stays readable when the tokens change.
    if (record.id === STYLOS) next.changes = stylosDraft(saved);
    write(folder(record.id) + '/history/' + next.revision, { revision: next.revision, sequence: next.sequence, updatedAt: next.updatedAt, subject, name: next.name, project: saved });
    write(folder(record.id) + '/project', next);
    return next;
  }
  function record(id) {
    if (typeof id !== 'string' || !ID.test(id)) throw new HttpError(404, 'No such project.');
    if (id === STYLOS) return stylos();
    const found = read(folder(id) + '/project');
    if (!found) throw new HttpError(404, 'No such project.');
    return found;
  }

  /** The Stylos project, moved in from the single-instance records the first time it is read.
   * A working copy made against older tokens moves as it is, marked stale: it can be read and
   * replaced, as before, but not published. */
  function stylos() {
    const found = read(folder(STYLOS) + '/project');
    if (found) return found;
    const base = { schemaVersion: 1, id: STYLOS, name: 'Stylos', revision: '0', sequence: 0, updatedAt: null, subject: null, saved: projectFromSnapshot(snapshot), draft: null, published: null };
    let next = base;
    const working = read('working'), published = read('published');
    // Records made against older tokens cannot become projects; they stay in their files for review.
    if (working) {
      next = { ...base, revision: working.revision, sequence: 1, updatedAt: working.updatedAt, subject: working.subject ?? null, changes: working.draft };
      try { next.saved = projectFromStylosChanges(snapshot, working.draft); }
      catch { next.stale = true; console.error('The Stylos working copy needs review against the new canonical source; it opens as it was saved and cannot be published until it is saved again.'); }
    }
    if (next.revision !== '0' && !next.stale) write(folder(STYLOS) + '/history/' + next.revision, { revision: next.revision, sequence: next.sequence, updatedAt: next.updatedAt, subject: next.subject, name: next.name, project: next.saved });
    // The plugin keeps reading what was published, even when the working copy was saved again since.
    try {
      if (published?.bundle?.source?.fingerprint === snapshot.fingerprint) {
        const revision = published.workingRevision ?? published.revision;
        const project = projectFromStylosChanges(snapshot, published.draft);
        write(folder(STYLOS) + '/published', { revision, updatedAt: published.updatedAt, subject: published.subject ?? null, project });
        next = { ...next, published: { revision, updatedAt: published.updatedAt } };
      }
    } catch { console.error('The published Stylos colors need review against the new canonical source; they are kept in published.json.'); }
    write(folder(STYLOS) + '/project', next);
    return next;
  }

  const summary = item => ({ id: item.id, name: item.name, revision: item.revision, sequence: item.sequence, updatedAt: item.updatedAt,
    drafted: Boolean(item.draft), published: item.published ?? null, stylos: item.id === STYLOS });
  const projects = {
    list() {
      stylos();
      return readdirSync(path.join(directory, 'projects'), { withFileTypes: true })
        .filter(entry => entry.isDirectory() && ID.test(entry.name)).map(entry => read(folder(entry.name) + '/project')).filter(Boolean)
        .map(summary).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    },
    open: id => record(id),
    create(project, subject) {
      const id = randomUUID();
      check(id, project);
      return revise({ schemaVersion: 1, id, name: project.name, revision: null, sequence: 0, updatedAt: null, subject, saved: null, draft: null, published: null }, project, subject);
    },
    keepDraft(id, draft) {
      const current = record(id);
      if (draft !== null) check(id, draft);
      const next = { ...current, draft };
      write(folder(id) + '/project', next);
      return next;
    },
    save(id, project, expected, subject) {
      const current = record(id); compare(current, expected);
      return revise(current, check(id, project), subject);
    },
    remove(id, expected) {
      if (id === STYLOS) throw new HttpError(400, 'The Stylos project cannot be deleted.');
      const current = record(id); compare(current, expected);
      rmSync(path.join(directory, folder(id)), { recursive: true, force: true });
    },
    history(id) {
      record(id);
      let names = [];
      try { names = readdirSync(path.join(directory, folder(id), 'history')).filter(name => name.endsWith('.json')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      return names.map(name => read(folder(id) + '/history/' + name.slice(0, -5))).filter(Boolean)
        .sort((a, b) => b.sequence - a.sequence).map(({ revision, sequence, updatedAt, name }) => ({ revision, sequence, updatedAt, name }));
    },
    revision(id, revision) {
      record(id);
      const found = typeof revision === 'string' && REVISION.test(revision) && revision !== '0' ? read(folder(id) + '/history/' + revision) : null;
      if (!found) throw new HttpError(404, 'No such revision.');
      return found.project;
    },
    /** The saved revision becomes the published one; a draft is not published. */
    publish(id, expected, subject) {
      const current = record(id); compare(current, expected);
      if (current.revision === '0') throw new HttpError(409, 'Save the project before publishing it.');
      if (id === STYLOS) { if (current.stale) throw new HttpError(409, STALE); stylosDraft(current.saved); }
      const updatedAt = new Date().toISOString();
      write(folder(id) + '/published', { revision: current.revision, updatedAt, subject, project: current.saved });
      const next = { ...current, published: { revision: current.revision, updatedAt } };
      write(folder(id) + '/project', next);
      return next;
    },
    /** The published project, public by its address. */
    published(id) {
      record(id);
      const found = read(folder(id) + '/published');
      if (!found) throw new HttpError(404, 'This project has not been published.');
      return found.project;
    },
  };

  // ---- The Stylos routes, unchanged for the editor and the plugin ----
  return {
    projects,
    working() {
      const current = stylos();
      return { schemaVersion: 1, revision: current.revision, updatedAt: current.updatedAt,
        // As saved, even against older tokens: the editor says it needs review, and saving again replaces it.
        draft: current.revision === '0' ? exportChanges(snapshot, createDraft(snapshot)) : current.changes };
    },
    save(draft, expected, subject) {
      const normalized = normalize(draft);
      const next = projects.save(STYLOS, projectFromStylosChanges(snapshot, normalized), expected, subject);
      return { schemaVersion: 1, revision: next.revision, updatedAt: next.updatedAt, draft: normalized };
    },
    publish(expected, subject) {
      const next = projects.publish(STYLOS, expected, subject);
      return { revision: next.revision, workingRevision: next.revision, updatedAt: next.published.updatedAt };
    },
    published() {
      const found = read(folder(STYLOS) + '/published') ?? (stylos(), read(folder(STYLOS) + '/published'));
      // An old publication that could not move in still needs review: it is not replaced by the canonical palette.
      if (!found && read('published')) throw new HttpError(409, 'Published colors need review against the new canonical source.');
      if (!found) return createFigmaBundle(snapshot, createDraft(snapshot));
      // A new canonical import must not silently serve colors chosen against old tokens.
      if (found.project.source?.fingerprint !== snapshot.fingerprint) throw new HttpError(409, 'Published colors need review against the new canonical source.');
      const draft = stylosDraft(found.project);
      const palette = importChanges(snapshot, draft);
      return createFigmaBundle(snapshot, palette, draft.coordinates ?? {}, importAssignments(snapshot, draft, palette));
    },
  };
}
