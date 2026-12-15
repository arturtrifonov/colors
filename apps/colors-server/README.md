# Colors workspace API

Owner direction, 2026-10-23: keep Colors and JSON import public; allow only the
owner to save the Stylos instance, using the existing Pocket ID service.

The browser editor is independent of this optional Node 24 service. The hosted
instance uses `openid-client` Authorization Code with PKCE, state, nonce and JWS
signature verification. The Pocket ID client has a dedicated owner-only group;
the API independently allowlists the owner's stable subject identifier. No
Heuristica client or group is reused or modified. Client credentials stay in the
server's mode-0600 `.env`. They are absent from frontend bundles and the plugin.

Routes:

| Route | Access | Purpose |
| --- | --- | --- |
| `GET /api/session` | public, no CORS | Current browser session or `user: null` |
| `GET /auth/login`, `GET /auth/callback` | public | Pocket ID code flow; only the allowed subject receives an editor session |
| `POST /auth/logout` | owner, origin + CSRF | End this Colors session |
| `GET /api/stylos` | owner | Saved working copy and revision |
| `PUT /api/stylos` | owner, origin + CSRF + If-Match | Validate and save a complete changes draft |
| `POST /api/stylos/publish` | owner, origin + CSRF + If-Match | Publish the saved revision |
| `GET /stylos-colors.figma.json` | public, anonymous CORS | Last published bundle, or the canonical initial palette |
| `GET /api/projects` | owner | Every project: name, revision, sequence, whether a draft is kept, what is published; `stylos: true` marks the Stylos project |
| `POST /api/projects` | owner, origin + CSRF | Create a project from a `colors-project` document, saved as its first revision (201) |
| `GET /api/projects/<id>` | owner | The project: its saved revision, draft and published revision |
| `PUT /api/projects/<id>` | owner, origin + CSRF + If-Match | Save a new revision; the draft is cleared |
| `PUT /api/projects/<id>/draft` | owner, origin + CSRF | Keep `{ "draft": project }`, or `{ "draft": null }` to drop it |
| `GET /api/projects/<id>/history` | owner | Every saved revision, newest first |
| `GET /api/projects/<id>/revisions/<revision>` | owner | One saved revision's project |
| `POST /api/projects/<id>/publish` | owner, origin + CSRF + If-Match | Publish the saved revision at the project's address |
| `DELETE /api/projects/<id>` | owner, origin + CSRF + If-Match | Delete the project and its history; refused for Stylos |
| `GET /projects/<id>.json` | public, anonymous CORS | The project's published revision, or 404 |
| `GET /projects/<id>.figma.json` | public, anonymous CORS | The published revision as the Figma plugin applies it (`colors-figma-transfer`), or 404 |

**Projects, step 2 of standalone Colors (`PLAN.md` §2).** The project routes
are the storage protocol: the editor's server store
(`apps/colors/src/server-store.mjs`) is the browser's `ProjectStore` over them,
and another host that answers them the same way can stand in. A project is a
`colors-project` document; a write is refused with 400 when it is not valid, 409
when `If-Match` is not the saved revision, 428 without it. Data lives in
`data/projects/<id>/`: `project.json` (saved revision, draft, published
revision), `history/<revision>.json` and `published.json`. The Stylos routes
above read and write the `stylos` project, every save of which must remain a
Stylos draft; the single-instance records are read into it once and left in
place. A working copy made against older tokens is served as saved, for review,
and cannot be published until it is saved again; a publication made against
older tokens is not moved and keeps answering that it needs review.

Working and published records are separate, for Stylos and every project. Ordinary visitors can use their
own local files and browser drafts; they cannot read the private working copy
or write server records. The browser can also explicitly open published colors.
Saving does not publish, and publication does not apply changes in Figma.
The existing plugin still performs anonymous reads and reviews before Apply.

Working drafts use the existing source-checked changes format. Server validation
shares the editor's palette shape and LCH/HEX projection checks. Limits are 1 MB
per draft, 5,000 palette paths and 10,000 changes/coordinates. `If-Match` rejects
stale saves/publication with 409; a user must reopen the working copy. The API
is one process owning its data directory. Writes use fsync and atomic rename;
each save/publication also leaves a revision in private `data/history/`.
Repository token files and the Figma library are not written by this service.

Sessions are opaque random identifiers in Secure/HttpOnly/SameSite=Lax host-only
cookies. Session records and single-use login transactions are held in memory,
bounded and expired after 8 hours / 10 minutes. Restarting signs users out but
preserves working and published records in the mounted data directory. The
logout ends Colors' session; it does not sign the user out of Heuristica or
Pocket ID. A fresh canonical source requires review of older stored drafts.

```sh
npm run server:build
node tools/colors-server.test.mjs
```

The tests run the real OIDC library with a local in-memory signed identity
provider fixture, not a production login bypass. They check PKCE, signatures,
audience, nonce, replay, the owner allowlist, guest isolation, CSRF/origin,
revision conflicts, persistence and explicit publication. The live deployment
additionally verifies anonymous 401s and public 200s, group membership and the
owner subject, plus the real Pocket ID login redirect. Completing the live
passkey sign-in and exercising the authenticated UI requires the owner's device.

Deployment and recovery: [`deploy/colors`](../../deploy/colors/README.md).
