Standard version: 1 (2026-11-25)

# Documentation standard

One way to write the Flare Engine's documentation, shared by every repo that carries this file: the
engine's guides and READMEs, and the docs site at flareengine.dev. A reader should be able to tell
from any page what it is for, what they need first and where to go next, and trust what it says.

Each repo holds its own copy of this file. The docs site's copy is the master: a change is made
there first, bumps the version on the first line, and is then copied to the other repos verbatim. A
copy changes only when that version changes.

The standard applies to every new page. An existing page that does not meet it yet is brought up
to it when an issue changes that page.

## 1. Page types

Every page is one of five types and does only that type's job. The first four come from Diátaxis
(https://diataxis.fr); the fifth is the docs site's own.

| Type | Its one job | Does not belong in it |
| --- | --- | --- |
| Tutorial | Teach by building one thing end to end, on one path | Choices between options, explanation beyond the step at hand, reference tables |
| How-to guide | Solve one task for a reader who knows the basics | Explanation of why, teaching the basics, a second task |
| Reference | State facts, completely | Instructions, opinions, narrative |
| Explanation | Say why the engine is the way it is | Steps to follow, complete API listings |
| Showcase deep dive | Show how one of the site's showcases is built from its own code | Claims about engine APIs the code does not use |

A page that needs another type's content links to a page of that type instead of growing a section
of it. The engine writes the how-to guides (`docs/recipes/`) and the sources that reference pages
are generated from; the docs site writes tutorials, deep dives, and explanation pages that summarize
and link the engine's design docs.

## 2. Voice

The base is the Google developer documentation style guide (https://developers.google.com/style).
On top of it:

- Second person, present tense, active voice.
- Sentence-case titles and headings.
- In published prose, ` - ` (space, hyphen, space) instead of an em dash. En dashes in ranges stay.
- Link text names where the link goes; never "here" or "this page".
- Every image has alt text that says what it shows; a purely decorative image has empty alt text.
- A term the reader may not know is defined, or linked, where it first appears.

## 3. Code samples

- Every sample compiles in its repo's gate. The engine checks the samples in its READMEs, specs and
  how-to guides with `scripts/check-readme-snippets.mjs`; the docs site checks every sample against
  the installed packages, and marks the few that show the site's own code instead.
- A sample is minimal but complete: it carries its imports and declares what it takes from its
  surroundings, so a reader can paste it and it typechecks.
- A sample uses the public package surface only, never a repo's internal paths.
- Every code fence names its language.

## 4. Truth

- One source per fact. Link to the page that owns a fact rather than restating it.
- The current version is never typed. A page that shows it reads it from generated data; a plain
  Markdown page says "the current release" and links to where the version is published. A
  historical version ("added in 0.4.0") is a fact like any other.
- A wrong page is a defect: it gets a defect issue and is fixed like broken code.

## 5. The how-to format

A how-to guide is a plain Markdown file in the engine's `docs/recipes/`, and the docs site imports
it without rewriting it. These rules keep that import possible, and the tooling that reads a guide
fails on a broken rule, naming the file and the rule:

- The first line is `# <title>`.
- The first paragraph is a one-sentence summary of the task.
- Headings are `##` and `###` only.
- Every code fence has a language.
- Links are absolute (`https://`), because the page is read away from its repo; no relative links.
- No raw HTML.

## 6. Page anatomy

- A page opens with what the reader will get from it and what they need first: the packages, an
  earlier page, a running project.
- Its body follows its type: steps in order in a tutorial or how-to, facts in a fixed order in
  reference, an argument in an explanation.
- It ends with where to go next: one to three links to the pages a reader most likely needs after
  this one.

## 7. Accessibility

- Headings go in order under the page title, `##` then `###`, never skipping a level.
- No meaning is carried by colour alone; a diagram or chart says the same in its labels or text.
- Every table has a header row, and tables hold data, never layout.
- Images follow the alt-text rule in part 2.
