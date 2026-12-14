# Colors

A colour-system editor. A project holds themes, a palette and the roles bound
to it; Colors keeps several projects in the browser or on the owner's server,
each with its draft, saved revisions and a published address. Stylos is one of
its projects. The editor is adapted from [Huetone](https://github.com/ardov/huetone)
(`apps/colors/LICENSE.huetone`).

Colors left the [Stylos](https://github.com/arturtrifonov/stylos) repository on
2026-12-14; its history up to then is kept here. [`PLAN.md`](PLAN.md) holds the
decisions that make it standalone and the order of the work; Stylos's `PLAN.md`
§4.4 is the record up to the move.

| Path | What it is |
| --- | --- |
| `apps/colors` | the editor, Svelte 5 on `@stylos/ui` ([README](apps/colors/README.md)) |
| `apps/colors-server` | the owner's server: sign-in, projects, publication ([README](apps/colors-server/README.md)) |
| `apps/figma-tokens` | the Figma plugin that reads published colours ([README](apps/figma-tokens/README.md)) |
| `deploy/colors` | the host at colors.arturtrifonov.com ([README](deploy/colors/README.md)) |
| `tools/` | the snapshot fetch, the host package, the plugin preview, the tests |

## What it takes from Stylos

- **`@stylos/ui`**, installed from git: the `ui-package` branch of the Stylos
  repository, pinned to a commit in `apps/colors/package.json`. Moving the pin
  is how Colors takes a newer package.
- **The Stylos snapshot**, the Stylos project's palette and roles, published at
  `https://stylos.arturtrifonov.com/colors/stylos.json` and fetched when Colors
  is built. The tests run on a pinned copy, `tools/fixtures/stylos.json`.

## Commands

```sh
npm install
npm run dev            # the editor at http://127.0.0.1:4175/
npm run dev:offline    # the same on the pinned snapshot
npm test               # the model, storage, server and plugin tests
npm run check          # svelte-check
npm run build          # apps/colors/dist/
npm run server:build   # apps/colors-server/dist/server.mjs
npm run figma:check    # the plugin type-checks
npm run stylos:pin     # move the pinned snapshot to the published one
```
