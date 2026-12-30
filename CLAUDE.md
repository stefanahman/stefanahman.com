# stefanahman.com

Astro blog, pnpm. `pnpm dev` (drafts visible), `pnpm build` (drafts excluded; prebuild runs `scripts/check-main-tags.mjs` and `scripts/check-banned-phrases.mjs`, both fail the build on violations in published posts).

Stefan is the creator and makes the choices. On decisions with real alternatives (structure, naming, what a post says), propose with reasoning and let him pick before implementing. His questions ("or?", "should we...?") open a discussion; they are not approval.

## content

Posts live in `src/content/writing/` as `.md`, or `.mdx` when using components (e.g. `Term`, the hover-translation tooltip in `src/components/Term.astro`). Frontmatter: `description` required, at least one main tag (`tech` or `life`) required for the RSS topic feeds, `draft: true` keeps a post out of production, `related: [slug, ...]` overrides the tag-based related-posts matching, `image` overrides the default OG image.

## gallery

`/gallery/` is a wall of photographs sold as prints. Unlisted for now (noindex, no menu item, not in the sitemap or llms.txt). Content is text, in `src/content/gallery/`:

- `<exhibition>.yaml`: its title and dates, the introduction, the prices per size, and what hangs on the wall from left to right. A series is four photographs with a wall and an introduction of its own.
- `<exhibition>/<name>.md` with `<name>.jpg` beside it: title, year, alt text, one Stripe payment link per size, and the story as the text. The file name becomes the address, `/gallery/<name>/`, so it never changes once it is public, and is never reused.

The words we use on the page: the **gallery** is the whole place, an **exhibition** is one show in it, with a title, an introduction and dates, and a **series** is four photographs in an exhibition that belong together and open on a wall of their own. That wall is `.room` in the code, and never "room" to a visitor.

Photographs are wall copies, at most 1200 px on the long side, cropped to 3:2, 4:5 or square (the frames in `src/assets/gallery/` exist in those shapes). Every picture in that folder exists as AVIF and as WebP, for browsers without AVIF: change both. A payment link charges the price it was made with, so a new price needs new links.

The original of a photograph is the file Stefan exports from Lightroom into his Drive folder "Gallery". It stays there, and the print lab gets it as it is. The repo is public: never commit an original. `pnpm wall-copy` makes the wall copy from it, on any machine with this repo:

```sh
rclone lsf gallery:                                # on Steflix; elsewhere, fetch the file from Drive by hand
rclone copyto "gallery:<file>" "/tmp/<file>"
pnpm wall-copy "/tmp/<file>" winter-2027/<name>    # writes the .jpg, and says what it cropped
```

`gallery:` works once Steflix is set up for it: steflix-stacks, `automation/claude-remote/README.md`, "The Gallery folder". Drive can hold a name twice, as after a second export, and `copyto` then takes one of the two without a word: when `lsf` shows that, ask Stefan to delete the wrong one first.

Look at the copy, and show it to Stefan before you push: a pushed branch is public, and a merge to main puts it on the wall. A drone photograph of land in Sweden also needs a permit from Lantmäteriet (spridningstillstånd) before it is published, unless an exception holds (https://www.lantmateriet.se/sv/spridningstillstand/undantag/), so ask Stefan which it is first.

To open a new exhibition, add its files and set `ON_NOW` in `src/lib/gallery.ts`. The build fails when something that hangs is missing a file or a link, or when an introduction is too long for its wall. The signature under it is `src/assets/gallery/signature.svg`. Its shape is 3 to 1 (`aspect-ratio` on `.signature`), and the page only uses its outline, so the colour comes from the text. The header with the name and the title stays away at the introduction and fades in on the way to the first photograph. How the title looks follows the theme of the photographs: Winter has the calm one, two lines alike, the second in the warm tone of the frames (`--second`). Hints are small letters on the wall and never look like buttons.

The shop's own pages are texts in `src/content/shop/`: `terms.md` is `/gallery/terms/` and `privacy.md` is `/gallery/privacy/`, both in Swedish and linked under every order button. The checkout links to those two addresses, so they never change. A word in [square brackets] is one still to fill in, and the build stops on it. `{address}` is the shop's address, which stays out of the repository: the deploy takes it from the secret `SHOP_ADDRESS` on GitHub, and other builds show `[address]`. A new address shows from the next deploy that changes a file.

## companion posts

For a topic with both a life and a tech dimension, prefer two companion posts over one dual-audience post. Life post keeps its reflective register; tech post can go into setup, code, dir structure, decision archaeology. Cross-link them via `related: [slug]` in both frontmatters, and inline at natural moments with varied anchor text ("the engineering companion" / "the reflection that made me build this"). Same anchor twice dilutes signals.

Trigger: at draft-start, when the tech content would take more than one skippable section to cover. Also valid: writing a companion to an existing post when the other side has grown substantial enough to stand alone.

Rules for both posts:

- Distinct titles, slugs, and descriptions. No verbatim overlap in metadata.
- Different primary tags (`life` vs `tech`) plus topic tags per dimension.
- No copy-pasted paragraphs. Ideas can echo, sentences don't.
- Each targets its own keywords in title, first paragraph, and headings.

Why: topic-cluster architecture drives more organic traffic and AI citations than dual-topic single posts when search intents are genuinely different (different queries, different reader profiles). Cleaner writing too: each post keeps its own voice register instead of forcing unity across dimensions.

## voice system

Two layers, both auto-loaded from `.claude/rules/`:

- `writing-style.md` — principles. Numbered rules; rule 5's banned phrases are build-enforced from `scripts/banned-phrases.txt` (the canonical list, outside `.claude/` so the Docker build can run the check).
- `voice-corrections.md` — evidence. Before/after pairs and vetoed words from editing sessions. Judgment-level, not build-enforced.

Capture discipline, every writing session:

- Hard veto ("never use X", "that's an AI tell") → record it in `voice-corrections.md` in the same turn, with Stefan's stated why. Rejected lines never touch disk; a later harvest cannot recover them.
- Softer rewrite-pairs → harvest in the pre-publish sweep (below).
- New feedback contradicting an existing entry → update or delete the old one. Newer supersedes.
- A veto that keeps recurring across posts graduates to a numbered rule (or, if mechanically matchable, to the banned-phrases block) and leaves voice-corrections.

## writing workflow

1. Draft with `draft: true`. Anchor in Stefan's published posts and `voice-corrections.md`, not generic blog voice. If the topic has both life and tech dimensions, decide the companion split first (see `## companion posts`).
2. Review via `/review-prose` (writing-coach agent). Stefan picks which findings to apply.
3. Commit the draft early; iterate in further commits.
4. Pre-publish sweep: harvest new voice pairs from this draft's editing history into `voice-corrections.md`, prune contradictions, set `pubDate` to the actual publish date. If the draft changed substantially since its last review, run `/review-prose <file> delta` on the final text — post-review edits are where new damage hides.
5. Flip `draft: false`, `pnpm build`, commit, push (deploy runs via GitHub Actions → Watchtower).
6. Linear: mark the post's ticket Done with the published URL attached (team `stefanahman`, project `stefanahman.com`). Create the ticket if none exists; file spin-off post ideas as Backlog tickets so they aren't lost.

The `newsletter` skill turns a published post into a Buttondown draft.
