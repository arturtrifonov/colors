# CLAUDE.md

Working rules for agent sessions in this repository, taken over from Stylos
when Colors left it.

## Decisions

Decisions about what Colors is and how it is built are the owner's. A decision
may be made in an implementation session when the owner makes it there,
explicitly: the agent states the decision being taken, in as many words, before
building on it, and records it in the same pull request. A decision that passes
in the background, implied by a diff, is what this rule forbids.

## Git

- **Never commit to `master`. Never `git merge`. Never `git tag`. Never push to
  `master`.** The hooks in `.githooks/` refuse both; `npm install` turns them on.
  Work goes to a branch off `master` and reaches it through
  `gh pr create --draft` and a squash-merge on GitHub.
- The PR title is the squash commit subject, in the imperative.
- Head branches are deleted after merge.

## A pull request: draft, then one word to merge

A pull request is opened as a draft. While it is a draft the owner looks at the
work and asks for more, and those changes go into the same pull request. When
the work asked for is done, offer the acceptance as the one decision of the
turn. On the owner's word that it is ready: mark it ready, ask Codex for a
review in a comment that says only `@codex review` (never mention Codex
anywhere else on the pull request), wait for the review, fix what is right in
the same pull request and answer in its thread what is not, then squash-merge
when nothing is left and CI is green. Stop and ask the owner when a finding
needs their decision, a check fails, or no review came in 30 minutes.

## Definition of done for a pull request

- `npm test`, `npm run check`, `npm run build`, `npm run server:build` and
  `npm run figma:check` pass.
- Every document describing a capability the change touches is corrected in the
  same pull request.
- Generated output is never edited by hand: `apps/colors/public/` comes from
  `npm run stylos:fetch`, `dist/` folders from their builds.

## Stack

The editor is Svelte 5 with TypeScript on `@stylos/ui`. Use the
`sveltejs/ai-tools` plugin and its autofixer for Svelte work.
