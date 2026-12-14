import { HttpError } from './store.mjs';
import { createFigmaTransfer } from '../colors/src/figma-transfer.mjs';

const publicWorking = record => ({ revision: record.revision, updatedAt: record.updatedAt, draft: record.draft });
// A project as the editor reads it: who saved it stays on the server.
const publicProject = ({ id, name, revision, sequence, updatedAt, saved, draft, published }) => ({ id, name, revision, sequence, updatedAt, saved, draft, published: published ?? null });
const PROJECT = /^\/api\/projects\/([^/]+)(?:\/(draft|history|publish|revisions\/([^/]+)))?$/;
const PUBLISHED = /^\/projects\/([^/]+?)(\.figma)?\.json$/;
const anyone = { 'Access-Control-Allow-Origin': '*' };
function json(data, status = 200, extra = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });
}
async function readJson(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) throw new HttpError(415, 'Send JSON.');
  const reader = request.body?.getReader(); if (!reader) throw new HttpError(400, 'Missing body.');
  const chunks = []; let length = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; length += value.byteLength;
    if (length > 1_048_576) { await reader.cancel(); throw new HttpError(413, 'The body is larger than 1 MB.'); } chunks.push(value); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON.'); }
}
export function createApp({ store, auth }) {
  return async request => {
    const pathname = new URL(request.url).pathname;
    try {
      if (pathname === '/health' && request.method === 'GET') return json({ ok: true });
      if (pathname === '/stylos-colors.figma.json' && request.method === 'GET') return json(store.published(), 200, { 'Access-Control-Allow-Origin': '*' });
      if (pathname === '/api/session' && request.method === 'GET') {
        const session = auth.session(request);
        return json(session ? { user: { name: session.user.name }, csrf: session.csrf } : { user: null });
      }
      if (pathname === '/auth/login' && request.method === 'GET' || pathname === '/auth/callback' && request.method === 'GET') {
        const result = pathname === '/auth/login' ? await auth.login(request) : await auth.callback(request);
        const headers = new Headers({ Location: result.location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
        for (const cookie of result.cookies) headers.append('Set-Cookie', cookie);
        return new Response(null, { status: 303, headers });
      }
      if (pathname === '/auth/logout' && request.method === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': auth.logout(request) });
      if (pathname === '/api/stylos' && request.method === 'GET') { auth.editor(request); return json(publicWorking(store.working())); }
      if (pathname === '/api/stylos' && request.method === 'PUT') {
        const session = auth.write(request);
        const draft = await readJson(request);
        return json(publicWorking(store.save(draft, request.headers.get('if-match'), session.user.subject)));
      }
      if (pathname === '/api/stylos/publish' && request.method === 'POST') {
        const session = auth.write(request);
        return json(store.publish(request.headers.get('if-match'), session.user.subject));
      }
      const published = PUBLISHED.exec(pathname);
      // The published project, or the same as the Figma plugin applies it.
      if (published && request.method === 'GET') {
        const project = store.projects.published(published[1]);
        return json(published[2] ? createFigmaTransfer(project, { id: published[1] }) : project, 200, anyone);
      }
      if (pathname === '/api/projects' && request.method === 'GET') { auth.editor(request); return json(store.projects.list()); }
      if (pathname === '/api/projects' && request.method === 'POST') {
        const session = auth.write(request);
        return json(publicProject(store.projects.create(await readJson(request), session.user.subject)), 201);
      }
      const route = PROJECT.exec(pathname);
      if (route) {
        const [, id, action, revision] = route;
        const expected = request.headers.get('if-match');
        if (!action && request.method === 'GET') { auth.editor(request); return json(publicProject(store.projects.open(id))); }
        if (action === 'history' && request.method === 'GET') { auth.editor(request); return json(store.projects.history(id)); }
        if (revision && request.method === 'GET') { auth.editor(request); return json(store.projects.revision(id, revision)); }
        if (!action && request.method === 'PUT') {
          const session = auth.write(request);
          return json(publicProject(store.projects.save(id, await readJson(request), expected, session.user.subject)));
        }
        if (action === 'draft' && request.method === 'PUT') {
          auth.write(request);
          const body = await readJson(request);
          store.projects.keepDraft(id, body?.draft ?? null);
          return json({ ok: true });
        }
        if (action === 'publish' && request.method === 'POST') {
          const session = auth.write(request);
          return json(publicProject(store.projects.publish(id, expected, session.user.subject)));
        }
        if (!action && request.method === 'DELETE') { auth.write(request); store.projects.remove(id, expected); return json({ ok: true }); }
      }
      return json({ message: 'Not found.' }, 404);
    } catch (error) {
      if (error instanceof HttpError) return json({ message: error.message }, error.status, pathname === '/stylos-colors.figma.json' || PUBLISHED.test(pathname) ? anyone : {});
      // Never log OAuth query strings, tokens, cookies or draft contents.
      console.error('Colors server request failed.');
      return json({ message: 'The server could not complete this request.' }, 500);
    }
  };
}
