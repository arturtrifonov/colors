# Colors — plan

What Colors is to become, the decisions that shape it, and the order of the
work. Decisions are the owner's (`CLAUDE.md`); each is recorded here in the pull
request that builds on it.

Colors was planned and its first two steps were built in the Stylos repository.
That record — the owner's direction from 2026-10-23, the spike, the slices of
steps 1 and 2 and how the move was made — stays in Stylos's
[`PLAN.md` §4.4](https://github.com/arturtrifonov/stylos/blob/master/PLAN.md),
as it was taken. From step 3 the plan is kept here.

## 1. Standalone Colors — owner decision, 2026-11-25

Colors is a standalone colour-system editor. Stylos is one project in it, not
the shape of the tool.

1. **Colors owns its data.** A project's palette, roles and coordinates live in
   Colors and leave it by export. Figma is not the source of truth and is not
   synchronised with; it is one export target and one import source. For Stylos
   the repository path is unchanged: Stylos's `tokens/` still comes from Figma
   through its `tokens:import`.
2. **Structure is inferred on import, not configured by hand.** A project is
   created from what already exists: Figma's native variable export first (DTCG
   documents, one per collection and mode), other DTCG producers and CSS custom
   properties later. The person sees what was recognised and corrects only the
   exceptions. LCH coordinates are derived from the imported HEX and then kept
   by the project.
3. **The model is general.** Any number of themes, any path depth, roles with
   alpha, coordinates, and optional project rules. Stylos's special scale and its
   checks are rules of the Stylos project, not of the tool.
4. **Projects.** One editor keeps several colour systems. A project is a full
   document with its own revisions, created by import, from a project file,
   empty, or as a duplicate. Each project has its own published address for the
   plugin.
5. **Storage is a pluggable layer, and the hosted server is the owner's only.**
   The editor reaches projects through one interface. The browser (IndexedDB,
   with file exchange) is how anyone else uses the tool; the owner's server sits
   behind the owner-only Pocket ID sign-in. Later, on demand: a self-hostable
   server, a remote host by URL and token, a local folder, a GitHub repository.

## 2. Work order

Estimated on 2026-11-25 at 22–34 focused days.

| Step | Scope | Estimate | State |
| --- | --- | ---: | --- |
| 1 | General project model; the editor on it; Stylos through an adapter | 4–6 days | Built, 2026-12-14 (Stylos) |
| 2 | Storage interface, browser and server projects, Stylos migration | 4–6 days | Built, 2026-12-14 (Stylos) |
| 3 | DTCG and Figma-export reader: token files become a project | 2–3 days | Built, §3 |
| 4 | The "what was recognised" review: questions answered before a project is made | 4–6 days | Built, §4 |
| 5 | Interface without Stylos roles: role tree, previews by scope; project list proper, an empty project, revisions | 5–8 days | Built, §5 |
| 6 | General export; Stylos rules as project rules; the plugin chooses a project | 3–5 days | Built, §6 |

Deployed 2026-12-15: the host runs `8feac0a`, the plugin is version `32aaad6` (from `cb82014`).
Waiting on the owner, outside the order: passkey sign-in and the signed-in
editor on the live host, and Apply/Undo in the Figma plugin's panel, for Stylos
and for a project.

## 3. Step 3 — token files become a project, 2026-12-14

The owner agreed the scope in the implementation session; the decisions below
were stated there before they were built.

1. **The plan moves here.** This file carries the decisions and the order from
   step 3 on; Stylos's §4.4 is the record up to the move.
2. **One import, two outcomes.** `src/import/build.mjs` turns read token files
   into a `colors-project` document. Errors stop it and nothing is made: a
   reference that does not resolve, a collection the roles need and the import
   lacks (said once, with the roles counted), a colour outside sRGB, files with
   no palette colour at all, which the editor could not open. Questions do
   not: the project is made and the questions are listed — an unnamed collection
   (Figma names export files after modes) and roles whose preview kind neither
   scopes nor names tell. The review of step 4 is where they are answered.
3. **Themes are modes.** The themes are the modes of the role collection with
   the most of them, or of the palette collection when there are no roles. Words
   every mode name shares are not the theme: `color.light` is Light, `Dark Mode`
   is Dark. Plain DTCG without modes is one theme, Default.
4. **A palette is themed only when the themes read different values.** It is
   themed when the themes reach different palette files (parallel collections
   or modes of one), and shared, keyed `*`, when they all reach one. A prefix
   every colour of a collection shares is a namespace, not a group, and is not
   kept in paths: `colors/blue/500` is `blue/500`, so a ramp's id is its hue.
   A collection that holds both literals and references — one DTCG file with
   primitives and the roles that use them — gives the palette its literals that
   are in a ramp or referred to; its other literals stay roles with their own
   value.
5. **Roles keep one step of each reference.** A role binds to a palette colour,
   to another role, or to its own value, as the export does; a binding the same
   in every theme is stored once, under `*`. A role whose reference lands in
   another theme's palette keeps that colour as its own value, with a warning.
   Opacity, preview kind (scopes first, then names) and descriptions are kept.
6. **A per-hue family becomes a rule only when it gives every role back.** Roles
   repeated for every hue with one step per theme, or one fixed colour, become a
   `hue-family` rule and are no longer stored, when none carries a description
   or opacity and they share one preview kind; lines covering the same hues are
   one rule. Otherwise they stay roles.

   **A rule line keeps its preview kind — owner decision, 2026-12-14**, on the
   review's finding that folding dropped the kinds: a `hue-family` rule may
   carry `kinds`, a preview kind by line template, and the roles a line makes
   take it. The field is optional and `colors-project` stays version 1. A
   Stylos draft records no such kinds and refuses them.
7. **The import is recorded.** `project.source` keeps the format, each theme's
   mode and the collections as read, for the general export of step 6.
   Coordinates are not stored on import: the editor derives them from HEX, and
   keeps the ones an edit makes.
8. **The editor's door is Open JSON** (labelled Import since §7). It takes several files at once. One
   project file or draft opens as before; token files are imported together as
   a new project in this browser, named after the day. What is still to settle
   is said in the notice until step 4 gives it a screen.

A Stylos export, written by Colors' own Figma export and imported, is the
project the Stylos adapter makes: the same palette, groups and special-scale
rule, and every role on the same colour, opacity and step in both themes. Its
backdrop reads as a surface, as its Figma scopes say.

## 4. Step 4 — the import review, 2026-12-14

The owner agreed the scope in the implementation session; the decisions below
were stated there before they were built.

1. **Every import goes through the review.** Token files opened with Open JSON (now Import)
   open the Import window (`ImportReview.svelte`); a project exists only after
   Create project, and Cancel leaves nothing.
2. **Questions are optional.** A role or rule line left without a preview kind
   stays without one and previews as a surface; a collection left unnamed stays
   unnamed. The window says how many questions are open.
3. **Only the exceptions are corrected:** the project's and the themes' names,
   unnamed collections, preview kinds — for a group of roles under one path or
   one by one — and whether a per-hue family is kept as a rule or as separate
   roles. Structure — what is a ramp, what is a theme, which palette a theme
   reads — is not edited here: recognised wrongly, it is a fault of the
   recognition, mended in `infer.mjs`, and after creation the editor edits it.
4. **Answers are overrides of what was recognised.** `build.mjs` takes them as a
   second argument rather than the window editing a finished document, so a
   file added or removed in the window — the library an error asks for, say —
   is recognised again with every answer kept. Recognition is cached by the set
   of files, so an answer does not read them again.
5. **Collection names are kept** in `project.source.collections`, for the
   export of step 6. The window holds a name against the collection's files,
   not its position, so it stays with that collection when files change.
6. **The window keeps no state.** Closed, the import starts over.

A file that is JSON but cannot be read or recognised is a problem the window
shows, with its name, like any other. The window lists each file with the
collection and mode it was read as, takes
more files or removes one, and shows what stops the import above everything
else; then the project and theme names, the collections, the palette's groups
with their swatches and notes, the roles by area with the per-hue families, the
preview-kind questions and the warnings.

## 5. Step 5 — the interface for any project, 2026-12-14

The owner agreed the scope in the implementation session; the decisions below
were stated there before they were built. The step lands in two pull requests:
roles first, then projects.

1. **Stylos takes the general role tree and previews by kind.** It has no
   layout of its own; what its view showed before — surfaces in rows of
   Default, Hover, Active and Disabled, the special roles by hue — the general
   tree gives it.
2. **Adding and removing roles belong to this step**, with the empty project
   that needs them. A Stylos draft refuses them, as its format records neither.
3. **Restoring a revision makes it the draft**; history is not rewritten.
4. **Renaming themes and collections in the editor is not in this step.**
5. **A preview kind is how a colour is shown, not what the role means —
   owner decision, 2026-12-15**, taken when the review showed Stylos's
   backgrounds previewed as buttons. What a role is for, the system says;
   Colors only chooses how to show its colour: as a background, a button (a
   surface), text, a border or a shadow. `background` joins the kinds; the value
   stays optional and `colors-project` stays version 1. The interface names the
   kinds by how they are shown — Background, Button, Text, Border, Shadow.
   Stylos's `background/*` roles and special lines are backgrounds; on import a
   fill is a background when a segment of its path is `bg`, `background`,
   `canvas` or `page`, or it may fill frames only, and a button otherwise.
   Previews stand on the roles shown as backgrounds.

### Roles of any project — built

- **The role tree** (`role-groups.mjs`) groups by path: area, section, family.
  A prefix every role shares is a namespace, not an area; a family whose roles
  are all state words, two or more, is a row with a column per state, in one
  order of states; words every family of a section starts with (Stylos's
  `special/`) name none of them.
- **Previews follow each role's kind**, Stylos's too; a role without one is a
  button (a surface). A surface is written in the sample ink that contrasts more with it,
  or the disabled ink on a disabled state. Outside Stylos the samples are the
  first surface and text roles and, as the inverted ink, the text role furthest
  in lightness from the first.
- **The inspector** binds a role, per theme, to a palette step, another role or
  its own value, sets its preview kind and shows its description. A binding
  that closes a cycle is refused. Stylos roles keep the step picker alone.
- **Every hue-family rule** is shown and edited in Families; rule lines are
  addressed by rule, so a project may have several.

### Projects — built

- **The Projects window** takes the place of the header's project list: Stylos
  and every kept project with where it is kept, when it was saved and whether an
  unsaved draft waits. A project is opened, renamed, duplicated with its draft,
  downloaded, copied to the server or deleted from there.
- **Renaming is a revision of its own.** The project's saved revision is saved
  again under the new name, and unsaved edits stay its draft, renamed too; no
  store or server route changes.
- **New project** makes an empty project: Light and Dark, one neutral ramp of
  eleven steps (OKLCH lightness 97 to 17, no chroma) shared by both, no roles.
  **Add role** takes a path and how the role is shown, and binds it in every
  theme to the first palette colour, for the inspector to bind from there;
  **Delete role** is refused while another role follows it, and a role made by a
  rule is changed through the rule. Reverting a role added since the project was
  opened removes it. Stylos offers neither: its draft records no new roles.
- **History** lists the open project's saved revisions. Compare shows in Changes
  how the draft differs from one, with no reverts; Restore makes it the draft as
  one edit, which Undo takes back and Save records as a new revision.

## 6. Step 6 — rules, export and the plugin, 2026-12-15

The owner agreed the scope in the implementation session; the decisions below
were stated there before they were built. The step lands in two pull requests:
the rules and the export first, then the plugin.

1. **Stylos's checks become project rules.** `same-steps` makes ramps with
   different steps an error; a hue-family rule's `fixedLines` names the lines
   that alone may target a fixed colour, the others keeping their own hue
   (FND-COLOR-08); `palette-only` binds every authored role to a palette step.
   The model enforces them; the Stylos adapter puts them in, and a copy of
   Stylos keeps them. What is about Stylos's draft format alone — two themes,
   every source token kept, no new roles, opacity unchanged — stays in the
   adapter. Rules are enforced, not edited in the interface: import, the
   adapter or a project file sets them.
2. **A project keeps its Figma layout.** An imported project keeps the
   collections and modes it was read from; Stylos has its own; a project made
   in Colors goes to the default layout. Export for Figma is DTCG files; other
   formats, CSS for one, follow on demand.
3. **The plugin reads a published project by its address**, and tells a
   conflict by its own mark on the values it wrote.
4. **Two pull requests:** Colors first, then the plugin.

### Rules and export — built

- **Rules.** `project.mjs` checks `same-steps`, `palette-only` and a hue
  family's `fixedLines`. A Stylos project carries all three; one kept before
  they were rules still reads, and its draft refuses rules changed rather than
  absent.
- **The Figma layout** (`figma` in the project) lists collections, each with
  the mode a theme takes in it (`*` for one shared mode) and what it holds: the
  palette — its groups when collections hold different colours — roles — the
  roles it holds and the rules whose roles it holds — or both. Anything not
  placed goes to the first collection that holds its kind. Import records the
  layout it read; Stylos's is `palette.light`, `palette.dark`, `color` and
  `color.special`; without one the default is `palette` and `color`.
- **Export for Figma** (`figma-export.mjs`) writes any project's DTCG files
  by its layout, with aliases by name, composed colours for opacity,
  descriptions and scopes from how a role is shown. A collection with one mode
  whose contents come to differ by theme is written with a mode per theme,
  rather than losing an edit; one holding both colours and roles keeps the
  roles it held. Every sample exported and
  imported again is the same project: collections and modes, palette, roles,
  kinds and rules. Stylos keeps its own export and plugin transfer.

### The plugin chooses a project — built

- **The server serves a published project as the plugin applies it** at
  `/projects/<id>.figma.json` (`figma-transfer.mjs`): its Figma files read into
  collections, modes and variables, each a colour or an alias by collection
  and variable name. Export for Figma downloads the same transfer for a
  project not published.
- **The plugin reads a project by its published address**, the one Colors
  shows, and remembers it in the user's Figma client storage until Use Stylos.
  Stylos stays the default and its path is unchanged.
- **Collections and modes are matched by name**, created where missing; a
  project needs no light/dark mapping.
- **Conflicts are told by the plugin's own mark.** Every value written for a
  project, an unchanged one too, is marked with what it is; a value that
  differs is a conflict only when it was changed in Figma since or never
  written by Colors, and overwrite or rebinding takes it over after review.
  Values that already match but carry no mark are offered to take over: Apply
  marks them and changes nothing.
- **The owner deploys** the new `code.ts` and `ui.html` through the account
  library, and the server, which serves the new address, through the host;
  Apply and Undo in the Figma panel remain the owner's acceptance.

## 7. The redesign from the Colors mockup — owner decisions, 2026-12-15

The owner's Figma file *Colors* draws the editor anew: the Colors signature
(three swatches cut from the curved capital of the Stylos pillar), one header,
a Projects home, a palette with an inspector beside it, and pages for import,
export, new and duplicated projects, adding a colour or a step, managing a
project, saving a revision and resetting the draft.

1. **There are two screens: the overview of projects and an open project.**
   The mockup's frames are states of these two, not two different headers.
2. **The look comes first, with no new behaviour**, one pull request at a
   time: the brand and the header, then Palette, Semantic, Special and Changes.
   Pages, navigation and new capabilities follow only as the owner decides them.
3. **What the mockup does not draw stays, in the new style**: sign-in, publishing
   and the published address, comparing with a revision, downloading a project,
   Undo/Redo and the preview controls on every tab.
4. **The Lightness, Chroma and Hue editors stay as they are.** The mockup's
   point editors are not taken.
5. **What is done to the open project as a whole lives on the Changes tab**,
   where Review changes leads: Save revision, History, Publish with the
   published address, Download, and the Stylos server workspace.

### The brand and the header — built

- The Colors signature replaces the `stylos | Colors` wordmark. Its mark comes
  from the mockup; it is indigo in the light chrome and white in the dark, as
  the mockup draws it. The app icon from the mockup is the favicon.
- One 64px header: the signature, the project button, the project's status and
  Sign in / Sign out on the left; Import, Export for Figma and Review changes on
  the right. Review changes opens the Changes tab and counts the edits, so the
  tab carries no badge.
- The tabs sit in their own row with Undo/Redo, Grayscale and the theme switch.
- Save revision, History, Publish with the published address, Download (draft)
  and the Stylos server workspace move to the Changes tab, where Review changes
  leads; Reset draft stays there. Signing out while a server project is open
  closes it and opens Stylos, since its draft can no longer be kept.

