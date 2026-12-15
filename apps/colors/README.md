# Stylos Colors

An owner-facing editor for the base Stylos colour tokens. It is an independent
Svelte application built on `@stylos/ui`: its own interface uses the released
tokens and components, and a draft shows only in the previews, never in the
chrome around them. The graphs keep native range and number inputs, because they
are the chart's own handles and the library has no Slider or Input Number yet.
The documentation site can carry its static build at `colors/`, but hosting it
with the site is optional. Local editing and file
exchange need no account. The optional hosted workspace uses Pocket ID for
server saves; fonts and the color engine remain local assets.

The editor is hosted at [colors.arturtrifonov.com](https://colors.arturtrifonov.com).
The owner-requested server package is in [`deploy/colors`](../../deploy/colors/README.md).
It serves this editor and the public `stylos-colors.figma.json` endpoint loaded
by Stylos Tokens. Everyone can open supported JSON and edit/download a local
draft. **Open published colors** loads the public saved palette. **Sign in**
in the header (Pocket ID) enables owner-only **Open working copy**, **Save working copy** and
**Publish colors**, which sit on the Changes tab. A working save stays private until explicitly published.
Browser drafts continue to persist locally, including across sign-in redirects.
The server has its own revision history and rejects stale saves from other tabs.

```sh
npm install
npm run dev             # http://127.0.0.1:4175/, on the published Stylos snapshot
npm run dev:offline     # the same, on the pinned copy in tools/fixtures/
npm run build           # apps/colors/dist/, deployable at any subpath
npm run check           # svelte-check
```

## First slice

- The snapshot is built by Stylos from its canonical tokens, including the
  generated special roles, and published at
  `https://stylos.arturtrifonov.com/colors/stylos.json`; `tools/stylos-snapshot.mjs`
  fetches it when Colors is built. No HEX is transcribed.
- Palette edits preserve existing token paths, both independent themes and the
  original values. Add row duplicates a numbered ramp in both themes; Add step
  interpolates a new numbered column across every hue. New hue groups receive
  their generated special roles immediately. New rows and steps can be removed
  without withdrawing source tokens. Huetone's OKLCH/CIELCH graphs and numeric controls edit the selected
  ramp. `mono` is displayed separately from numbered ramps.
- Semantic and Special (Families outside Stylos) show the role tree of
  `src/role-groups.mjs`, the same for every project: area, section and family
  from the role's path, a prefix every role shares skipped as a namespace, and a
  family whose roles are state words (default, hover, pressed, disabled…) as a
  row with a column per state. In context previews follow each role's preview
  kind — how its colour is shown, not what the role means: backgrounds behind a
  tile, buttons (surfaces) as tiles written in whichever sample ink reads better
  on them, borders as borders, text as text and shadows with their real
  opacity; a role without a kind is shown as a button. Swatches shows the resolved colours.
  Contrast ratios compare the selected pair of opaque colours; they do not
  establish component or interface accessibility. Translucent pairs have no
  ratio until a compositing context is defined.
- **Semantic roles are reassigned here.** Choosing a role opens its bindings for
  every theme: pick a hue, then a step, separately per theme (FND-COLOR-05).
  Any palette step qualifies, including new rows and steps. Outside Stylos a
  role may instead follow another role or keep its own value, and how it is
  shown — Background, Button, Text, Border or Shadow — is set here; its description is shown. A binding that would close a
  cycle is refused. The role's opacity stays as it is. A new step or row a
  reassigned role uses cannot be removed until the role moves elsewhere. A
  Stylos draft records palette steps only, so Stylos roles keep the step picker.
- **Hue-family rules are set here**, every one a project has. Stylos has one,
  its special scale. Special opens with the eleven lines of
  `tokens/_special.yaml`: one step per role and theme, followed by every hue at
  once, and a strip showing the result in all of them (FND-COLOR-14). A step must
  exist in every hue and a role keeps its own hue; only the disabled roles name
  a fixed hue (FND-COLOR-08). Clicking a card in Special opens its palette step.
- Drafts persist locally in this browser. Import / Download draft (on the Changes tab) transfers a
  versioned JSON file between sessions. A SHA-256 fingerprint covers palette, semantic
  and special-scale records; a stale draft is rejected and remains downloadable
  for recovery rather than being silently overwritten.
- Undo / Redo covers HEX and graph edits, bulk commands, row/step additions and
  removals, role and scale assignments, opening a draft, gamut correction and Reset draft. A continuous
  graph gesture or input edit is one history entry. Ctrl/Cmd+Z undoes;
  Ctrl/Cmd+Shift+Z or Ctrl+Y redoes. Text fields keep their native text undo.
  Reset draft sits on the Changes tab and resets both themes; Undo recovers the
  draft. History retains up to 60 actions in the current session. Reload restores
  the draft and provides one undo back to source; the full history is not saved.
- The palette grows with the page and has no internal scrolling. On desktop the
  inspector stays beside it and can scroll independently. Color space appears
  first; the introductory hero has been removed from the working area.
- **Grayscale** beside Light/Dark pins a neutral preview; hold **B** for a
  temporary preview, as in Huetone. Releasing B or leaving the window restores
  the unpinned view. Typing in a field keeps its normal keyboard behaviour.
  Samples retain lightness in the selected OKLCH/CIELCH space with chroma set
  to zero, including raw graph coordinates for palette steps. Palette, role
  previews and source/draft samples share this display mode; alpha is retained.
  Graphs and their gamut control keep showing the actual editable colours.
  Token values, contrast calculations, history, exports and server saves are
  unchanged; the preview preference lasts only for this session.
- Changes can be reviewed against current canonical tokens, without writing, by
  `npm run colors:review` in the Stylos repository, which reads the draft through
  its own copy of the format.

The review command checks the whole proposed token set through the real CSS
builder, including new generated special families, both themes and alpha.
`--out` creates `review.txt`, `impact.json`, `tokens.css`, `tokens.json` and the
validated `draft.json` in a preview directory; when the scale changed it adds the
proposed `_special.yaml`, the authored file with its header kept. The impact file lists changed
semantic/special values per theme with their binding and opacity. CSS uses the
same sRGB mapping as the browser and reports out-of-gamut points explicitly.
The preview is ready to try in a consumer without changing the source palette.

Draft format 3 adds `roles` and `scale` beside `changes`, each entry naming its
theme, its original binding and the new one, so a stale edit is refused as a
palette one is. Formats 1 and 2 still open. The Figma transfer, the DTCG files
and server saves carry both. In the plugin, a role whose binding changes is a
conflict until **Replace existing role bindings with Stylos bindings** is on. Role bindings then return to the
repository through Figma and `tokens:import`; the special scale never does, because
`tokens/_special.yaml` is authored, so a scale change lands by adopting the proposed
file.

**Export for Figma** downloads standard DTCG color JSON for Figma's built-in
Variables → Import mode. Each collection/mode has its own file: `palette.light`,
`palette.dark`, `color` Light/Dark and `color.special` Light/Dark. Import palette
collections first, then the two role collections. Names remain canonical token
paths. The export uses the current draft, including additions, sRGB projections,
alpha and generated Special roles; grayscale is display-only. Standard sRGB
objects carry values, and Figma extensions carry scopes and alias targets by name.
Translucent aliases use the composed-color extension recorded in Figma exports.
The Special files are separate; existing variables are not migrated or deleted.

Every other project has **Export for Figma** too (`src/figma-export.mjs`,
`src/ProjectExport.svelte`): one DTCG file per collection and mode, laid out
as the project keeps it in `figma` — the collections and modes it was imported
from, or by default a `palette` collection with a mode per theme (one mode,
`Value`, for a shared palette) and a `color` collection with a mode per theme.
Roles keep real aliases by variable and collection name, opacity as a composed
colour, their description, and scopes from how they are shown: Background as
frame fills, Button as frame and shape fills, Text as text fills, Border as
strokes, Shadow as effects, a role with no kind on all scopes. An exported
project imports again as the same project. The same files read into
collections, modes and variables are the Figma plugin's transfer
(`src/figma-transfer.mjs`): the server serves a published project that way at
`/projects/<id>.figma.json`, and **Download plugin transfer** gives it for one
that is not published.
Tests read the documents with the repository's Figma-export parser, including
both themes, edits, aliases, opacity and additions. Browser QA verifies the actual
download. Native import in the real Figma editor remains owner acceptance.

The server's `/stylos-colors.figma.json` remains the versioned **plugin protocol**,
not a native-import file. It includes the full source, role bindings and graph
coordinates for comparison and round-trip validation. **Advanced → Download
plugin transfer** exports this protocol as `stylos-colors.plugin.json` for an
unpublished draft. [Stylos Tokens](../figma-tokens/README.md) normally reads the
published server endpoint directly. **Import** still accepts matching plugin
transfers and drafts; native DTCG mode files are an outbound export. Canonical
repository updates continue through the existing Figma export and `tokens:import`
path. The editor does not edit semantic bindings, the special scale or consumer
themes in this slice.

The editor works from HTTP(S); browser modules require a local server rather
than opening `index.html` directly from disk. Restart `npm run dev` after Stylos
publishes new canonical tokens to fetch the snapshot again; `npm run stylos:pin`
moves the tests' pinned copy to it.

## Project model

`src/project.mjs` is the general model of standalone Colors, step 1 of the work
order in [`PLAN.md`](../../PLAN.md) §2: a `colors-project` document with any
number of themes, a themed or shared palette, roles bound to colours, roles or
values, and rules: `hue-family` rules, whose lines may name the preview kind of
the roles they make and, with `fixedLines`, which lines alone may name a fixed
colour; `same-steps`, which makes ramps with different steps an error; and
`palette-only`, which binds every authored role to a palette step. Stylos
carries its checks as these rules, so a copy of it keeps them. A project may
also keep its Figma layout, `figma`: the collections it goes to. `src/stylos-project.mjs` reads the Stylos snapshot
and `stylos-color-changes` drafts into it and writes them back. The editor holds
a project as its state; `src/session.mjs` has the edits that compare against the
opened project. `src/source.mjs` decides where a session's project comes from:
Stylos, with its draft format, server workspace and Figma export, or a kept
project. The interface follows the project's themes, however many there are.

`src/storage.mjs` is where projects are kept, step 2 of the work order. The
editor reaches them only through a `ProjectStore`: list, open, create, keep a
draft, save against a revision, history, a revision, remove. The browser's store
writes to IndexedDB, or to memory for the life of the page where IndexedDB is
unavailable. A kept project is its last saved revision plus a draft written on
every edit; Save records the draft as a new revision, refused when the project
was saved elsewhere since it was opened, and the browser keeps the last 50
revisions. The project button in the header, named after the open project, and
the Colors signature beside it open the Projects window (`src/ProjectsWindow.svelte`): Stylos and every kept
project, where each is kept, when it was saved and whether it holds an unsaved
draft. From there a project is opened, renamed — a revision of its own, with
any unsaved edits kept as its draft —, duplicated with its draft, downloaded,
copied to the server or deleted. New project starts an empty one
(`src/new-project.mjs`): Light and Dark, one neutral ramp of eleven steps
built in OKLCH and shared by both, no roles; Semantic's Add role and the
inspector's Delete role build its roles, a role others follow is not deleted,
and Revert removes a role added since the project was opened. Import token
files… and Import with a `colors-project` file add one too. History
(`src/HistoryWindow.svelte`) lists the open project's saved revisions:
Compare shows in Changes how the draft differs from one, without reverts;
Restore makes it the draft, as one edit that Undo takes back, and Save records
it as a new revision — history is never rewritten.

`src/server-store.mjs` is the same `ProjectStore` over the owner's server
(`apps/colors-server`). Signed in, server projects join the Projects window,
kept on the Server; their draft is kept on the server, Publish serves the saved revision
at the project's public address, and Copy to server keeps a browser project
there with its revision and draft. `src/server.svelte.ts` holds the owner's
session for the list and the Stylos workspace.

## Import

`src/import/` makes a project of what a colour system already is, step 3 of the
work order ([`PLAN.md`](../../PLAN.md) §3). `read.mjs` reads Figma's native
variable export (DTCG with `com.figma.*` extensions, one file per collection and
mode) and plain DTCG; `infer.mjs` recognises collections, palette ramps and their
direction, themes and how they reach the palette, role hierarchy, states, preview
kinds and per-hue role families; `build.mjs` makes a `colors-project` of it:
themes from modes, a themed or shared palette with ramps and loose colours, roles
bound one step at a time to a colour, a role or their own value, and per-hue
families as `hue-family` rules where the rule gives every role back. What stops
an import — references that do not resolve, a collection the roles need and the
files lack — is an error, and nothing is made; what it cannot tell — a
collection's name, a role's preview kind — is a question, and the project is
made.

In the editor, Import takes several files at once, and token files open the
import review (`src/ImportReview.svelte`, [`PLAN.md`](../../PLAN.md) §4): each
file with the collection and mode it was read as, more files added or one
removed, what stops the import, and what was recognised — themes, collections,
palette groups, roles and per-hue families. The person names the project, its
themes and unnamed collections, sets preview kinds the export does not tell, and
keeps a family as a rule or as separate roles; `build.mjs` takes these answers as
overrides of the recognition. Create project keeps it in this browser; Cancel
leaves nothing. `report.mjs` prints the recognition:

```sh
npm run import:report -- path/to/export-folder
npm run import:report -- --samples      # Stylos and four other layouts
```

## Upstream

The colour engine, interpolation, graph controls and worker renderer under
`src/huetone/` derive from [Alexey Ardov's Huetone](https://github.com/ardov/huetone),
commit `edb99b2e5c3b65510884ee354888188ec225fbca`. Its MIT notice is retained in
[`LICENSE.huetone`](LICENSE.huetone). Dependencies are managed by the root npm
lockfile; no git submodule or runtime connection to upstream is used.

The Stylos adapter replaces upstream's presets, palette store, app shell and
export. Graph adaptation adds accessible control names, caps the worker pool,
cancels stale renders and releases bitmaps. Colour-space switching is a view
operation and does not rewrite unedited HEX values. Graph edits retain their
original LCH coordinates alongside the sRGB preview. Out-of-sRGB colours are
hatched and labelled; Make colors displayable explicitly accepts Huetone's
chroma-reduced sRGB projection for those points in the active theme. Applying
hue to the row or lightness to the step preserves coordinates too.

The version 2 changes format carries additions with `before: null` in both
modes and an optional coordinate map keyed by `mode:hue/step`. Version 1 drafts
remain readable. The browser checks coordinate/HEX agreement on import and
restore; the read-only CLI shares that projection check and also validates
shape, source fingerprint, coordinate ranges, complete hue/step membership,
both modes and the downstream CSS build. Canonical tokens continue
to contain only sRGB HEX. Large swatches use an outline on hover without motion.
