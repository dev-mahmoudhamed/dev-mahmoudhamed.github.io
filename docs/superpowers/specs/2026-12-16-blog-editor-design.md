# Blog editor: write and publish posts from the site

Date: 2026-12-16
Status: approved 2026-12-16

Prerequisite (Mahmoud): turn off GitHub Pages on the `UniversityAPIs` and `Will_UI` repos.

## Intent

Mahmoud wants to write, edit and publish blog posts from inside his own site, in a
rich editor, instead of hand-editing `posts/posts.js` and pushing. It is a personal
tool with exactly one user (him). The site stays a plain static site on GitHub Pages:
the editor saves posts straight into the site's GitHub repo through the GitHub API.

## Goals

- A hidden admin page where he signs in once and then manages all posts.
- A rich text editor with a full fixed toolbar, that feels like writing the real article.
- Create, edit, save as draft, publish, move back to drafts, and delete posts.
- Upload images from the editor into the repo.
- Public pages (home, Writing, article) keep working and show exactly what was written,
  including images and tables.

## Non-goals

- No server of any kind. Explicitly no Cloudflare Worker, no database, no OAuth app.
- No multiple users, roles, comments, scheduling, or post analytics.
- No build step for the site (no npm, bundler or framework). It stays plain HTML, CSS and JS files.

## Anti-goals (would be a failure even if it works)

- A publish that leaves the post list and the post file out of step (half-written state on the live site).
- Silently overwriting a newer version of a post (e.g. edited from another device or on GitHub).
- Losing a post being written because the tab closed or the network failed.
- The admin page leaking the token anywhere except to `api.github.com`.

## Constraints

- Repo: `dev-mahmoudhamed/dev-mahmoudhamed.github.io`, branch `main`, **public**.
- Deploy: `.github/workflows/static.yml` deploys the whole repo to Pages on every push to `main`
  (takes about a minute). GitHub Pages serves files with roughly a 10 minute browser cache.
- Existing look: `assets/css/styles.css` (ink `#16203a`, marker `#ffe066`, Geist / Geist Mono,
  light and dark themes via `data-theme`). The admin page must use the same look.
- Existing public pages read posts from `posts/posts.js` (`window.BLOG_POSTS`) and render
  Markdown with a small hand-written renderer in `assets/js/main.js`.
- Owner preferences: pragmatic code, few files, no over-engineering.

## Decisions made with Mahmoud

1. **Sign-in: paste a GitHub token.** A fine-grained personal access token limited to this one
   repo, with "Contents: read and write". He pastes it once on the admin page; it is checked
   against the GitHub API and kept in that browser's `localStorage`. "Sign out" deletes it.
   No OAuth and no Worker.
2. **Scope: manage everything.** Post list; edit and republish; drafts; move to drafts
   (unpublish); delete; image upload.
3. **Drafts live in the site repo.** Hidden from the public site, but readable by anyone who
   browses the public repo on GitHub. He accepted that.
4. **Layout: "C with A's toolbar"** (mockups in this conversation):
   - Posts list screen (shared by both mockups): filter tabs All / Published / Drafts with counts,
     a search box, a table of title (with tags or "Edited …" under it), status pill, date, and
     Edit / View / ⋯ menu (View on site, Move to drafts, Delete…). Header shows
     "Signed in as dev-mahmoudhamed", Sign out, "+ New post".
   - Writing screen: top bar with ← Posts, status pill, save state, Preview, ⚙, Save draft
     (drafts and new posts only; also Ctrl/Cmd+S) and Publish… (shown as "Update" for a
     published post) (my call: the C mockup had no
     Save draft button, but the scope needs one; saving is manual, never automatic to GitHub).
     Under it a **full toolbar pinned to the top while scrolling**: text style dropdown
     (Paragraph, Heading 2, Heading 3), bold, italic, underline, strikethrough, inline code, link |
     bulleted list, numbered list, quote | code block (with language picker), image, table,
     divider | undo, redo. Below: a centered writing column styled like the real article
     (big title field, then the body).
   - Typing `/` on an empty line opens a small insert menu (image, code block, table, quote,
     divider, list). The pop-up toolbar on text selection from mockup C is **dropped**, since
     the fixed toolbar does the same job.
   - **Publish…** opens a box with summary, tags, link (slug) and date, plus "Publish now".
     **⚙** opens the same box at any time (for drafts too) with "Save" instead of "Publish now".
   - After publishing: a green notice "Published. It'll be live at /post.html?slug=… in about a
     minute" and a "View on site" button; the top bar shows Published and an "Update" button.
5. **Editor engine: Tiptap**, loaded as ES modules from a CDN (no build step), with a
   toolbar and insert menu built in the site's own style. Posts are stored as Markdown.
6. **Public Markdown rendering: switch to `marked`** (loaded from a CDN) so images and tables
   render; it replaces the hand-written renderer in `main.js`.
7. **Editing a published post never saves half-finished text to GitHub.** For a published post
   there is no Save draft: edits stay in the local autosave until "Update", which publishes them
   in one commit. (Reason: every push to `main` deploys the whole repo, so a saved half-edit of
   a live file would go live with the next unrelated publish.) To take a live post offline, use
   "Move to drafts".
8. **Token stays in `localStorage`**, and the other GitHub Pages sites on the same address are
   turned off first: `UniversityAPIs` and `Will_UI` both serve under
   `dev-mahmoudhamed.github.io/…` and share its storage. Mahmoud turns Pages off on both repos
   (repo Settings → Pages) before the editor goes live. Any future project site must be hosted
   elsewhere (e.g. pages.dev), not as a Pages site of another repo on this account.

## Approaches considered

| | Approach | Trade-off | Outcome |
|---|---|---|---|
| Sign-in | Pasted token vs "Sign in with GitHub" (needs a Worker to hold the OAuth secret) | Token: no server, fastest; key sits in the browser. OAuth: nicer, safer on shared devices, needs a server. | **Token** (no Cloudflare wanted) |
| Drafts | Site repo / separate private repo / browser only | Site repo: simplest, drafts visible on GitHub. Private repo: private, more code. Browser: one device, can be lost. | **Site repo** |
| Editor | Tiptap / Toast UI Editor / hand-made `contenteditable` | Tiptap: headless, matches the site, more UI work. Toast UI: fastest, own boxed look, heavier, would look like mockup A. Hand-made: no deps, fragile (paste, lists, tables). | **Tiptap** |
| Layout | A settings column / B list + editor / C clean page + Publish box | A: everything visible. C: calm writing. B dropped by Mahmoud. | **C + A's full toolbar** |

## Design

### Files

New:
- `admin.html` — the admin page (sign-in, posts list, writing screen; one page, screens swapped by JS).
  `<meta name="robots" content="noindex">`, not linked from anywhere.
- `assets/js/admin.js` — admin logic (ES module): GitHub API, posts list, editor, publish box.
- `assets/css/admin.css` — admin-only styles, built on the tokens in `styles.css`.
- `posts/index.json` — the list of posts (metadata only).
- `posts/<slug>.md` — one Markdown file per post (body only, no front matter).
- `posts/images/<slug>/<file>` — images for a post.

Changed:
- `assets/js/main.js` — read `posts/index.json` + the `.md` files instead of `window.BLOG_POSTS`;
  render with `marked`; skip drafts everywhere.
- `index.html`, `blog.html`, `post.html` — load `marked`; stop loading `posts/posts.js`.
- `README.md` — "Publish a post" section points to `/admin.html`.
- `sitemap.xml` — kept in sync by the editor (see Publishing).

Removed: `posts/posts.js` (after its three posts are migrated).

### Post data

`posts/index.json`:

```json
{
  "posts": [
    {
      "slug": "from-25-minutes-to-20-seconds",
      "title": "Cutting a Legacy .NET Batch Job from 25 Minutes to 20 Seconds",
      "date": "2026-11-18",
      "tags": [".NET", "Performance", "SQL Server"],
      "summary": "How eliminating N+1 queries …",
      "status": "published",
      "minutes": 2,
      "updated": "2026-12-16T14:20:00Z"
    }
  ]
}
```

- `status` is `published` or `draft`. Public pages ignore drafts.
- `minutes` (reading time) is computed by the editor on save, so the public list does not need
  to download every post body. Public pages fall back to computing it if it is missing.
- `slug` is made from the title (lowercase, ASCII letters/digits/hyphens) on first save,
  editable in the Publish box until the post is first published, then locked (links must not
  break). Must be unique; the editor refuses a duplicate.
- `date` defaults to the first publish date; editable in the Publish box.

Migration: the three posts in `posts/posts.js` become three `.md` files plus `index.json`
entries, content unchanged, all `published`.

### Sign-in

- Admin page opens on a sign-in screen: one field for the token, a short "How to create the
  token" help (fine-grained token, only this repository, Contents: Read and write; expiry up to
  a year), and "Sign in".
- On sign-in: `GET /user` and `GET /repos/{owner}/{repo}` with the token. Success requires the
  login `dev-mahmoudhamed` and push permission on the repo; otherwise show why and stay on the screen.
- Token stored in `localStorage` (`mh-admin-token`). Any API 401 later sends the user back to
  sign-in with "Your token expired or was revoked. Paste a new one." (current editor content is
  kept in the local autosave, see below).
- The token is only ever sent to `https://api.github.com`. The admin page must not load any
  analytics or third-party scripts besides the pinned CDN modules it needs.

### Reading posts in the admin

- Read `posts/index.json` and `posts/<slug>.md` through the GitHub contents API (not from the
  Pages site), so the admin always sees the latest commit, including drafts, without waiting for
  the deploy or the Pages cache. Keep each file's blob `sha` for conflict checks.

### Saving and publishing (one commit each)

Every save is one commit made with the Git Data API (create blobs → create tree from the current
`main` commit → create commit → update `refs/heads/main`), so all files of an action change
together:

| Action | Files in the commit | Commit message |
|---|---|---|
| Save draft (drafts and new posts only) | `posts/<slug>.md`, `posts/index.json`, new images | `Draft: <title> [skip ci]` |
| Publish / Update | same, status `published`, plus `sitemap.xml` (URL added if missing) | `Publish: <title>` |
| Move to drafts | `posts/index.json` (status `draft`), `sitemap.xml` (URL removed) | `Unpublish: <title>` |
| Delete | remove `posts/<slug>.md`, its `posts/images/<slug>/` files, its `index.json` entry, its sitemap URL | `Delete: <title>` |

- `[skip ci]` on draft saves avoids a Pages deploy for something the public cannot see.
  (Draft files still end up deployed with the next publish; they are just not listed.)
- **Conflict check:** before committing, re-read the current `main` ref and the blob shas of the
  files being changed. If `index.json` or the post's `.md` changed since the editor loaded them,
  stop and show "This post changed elsewhere since you opened it" with "Reload" (lose local
  changes after a confirm) and "Copy my text" options. If only other posts changed, rebuild
  `index.json` from the fresh copy plus this post's entry and continue.
- Updating the ref uses `force: false`; if it fails because `main` moved, retry the whole
  sequence once from the fresh ref, then show the conflict message.
- Delete asks for confirmation naming the post and saying it cannot be undone from the editor
  (it can still be restored from git history).

### Autosave (local only)

- While writing, the editor saves the title, body and settings to `localStorage` every few
  seconds and on tab hide, keyed by slug (or `new` for an unsaved post).
- The top bar shows "Saved on this device" / "Saved to GitHub 2 min ago" / "Unsaved changes".
- Opening a post that has a newer local autosave than its GitHub version offers
  "Restore your unsaved changes?".
- A successful GitHub save clears that post's local autosave.
- Images not yet saved to GitHub are not kept across a tab close (my call: no IndexedDB, to keep
  it simple). The restore prompt says "Images added since your last save need to be added again",
  and those image nodes are removed from the restored text.
- Leaving with unsaved changes (← Posts, closing the tab) asks for confirmation.

### Editor

- Tiptap with: starter features (paragraph, headings 2–3, bold, italic, strike, inline code,
  lists, quote, code block, horizontal rule, undo/redo), underline, link, image, table, and a
  Markdown serializer/parser so content loads from and saves to Markdown.
- Underline has no Markdown syntax; save it as `<u>…</u>` inline HTML (marked passes it through).
- Code blocks carry a language (picker in the block: plain, csharp, typescript, javascript, sql,
  json, yaml, bash, go, html, css) written as the fence info string.
- Paragraph and heading text direction is `dir="auto"`, so an Arabic line aligns right by itself.
- Toolbar buttons show active state for the current selection and have tooltips with shortcuts.
- Pinned CDN versions (exact version numbers in the import URLs), so the editor does not break
  when a library publishes a new major version.

### Images

- Insert via toolbar, `/` menu, paste, or drag and drop.
- Before upload the browser resizes images wider than 1600 px and re-encodes JPEG/PNG photos as
  WebP (quality about 0.85); GIF and SVG are uploaded as they are. Reject files over 5 MB after resizing.
- The image is shown at once from a local blob URL with an "uploading" state, and is written to
  `posts/images/<slug>/<timestamp>-<safe-name>.<ext>` as part of the next Save draft / Publish
  commit (not as a separate commit). New posts get their slug at that first save.
- The editor asks for alt text when an image is inserted (can be left empty, with a hint).
- In Markdown the image path is relative to the site root, e.g. `posts/images/<slug>/x.webp`,
  so it works on `post.html`.

### Preview

- "Preview" opens a full-width overlay that renders the current content with the same
  `marked` + `.prose` styles as `post.html` (title, meta, "In short" box, body). No commit needed.

### Public pages

- `main.js` fetches `posts/index.json` with `cache: 'no-cache'` (revalidate, so a new publish shows
  up within about a minute instead of ten), filters out drafts, sorts by date.
- Home cards and the Writing list use only `index.json`. `post.html` fetches
  `posts/<slug>.md` (also `no-cache`) and renders it with `marked`; the table of contents,
  numbered heading chips, share links, author box and post nav keep working as today.
- A draft slug opened on `post.html` shows the same "This post does not exist" message.
- Rendered HTML goes through DOMPurify (CDN, pinned) on `post.html` and in the admin Preview,
  allowing `<u>` (my call: Mahmoud reads his own posts in the browser that holds the token, so
  pasted HTML must never run there).
- Prose styles gain rules for images (rounded, full column width, optional caption from alt text
  is out of scope) and tables (borders, header row, horizontal scroll on small screens).
- Loading and error states: a short "Loading…" line while fetching, and "Couldn't load posts.
  Refresh to try again." on failure.

### Admin page look

- Same header brand mark and theme toggle as the site, light and dark themes.
- Desktop-first; usable on a tablet. On phones the posts list works; the writing screen
  works but is not optimised (toolbar scrolls sideways).

## Left to the builder

- Exact Tiptap major version and the Markdown extension to use (must load from a CDN as ES
  modules without a build step; pick versions that work together and pin them).
- Exact `marked` version; whether to add `marked` GFM table support options.
- Internal structure of `admin.js` (screens, helpers), and exact wording of help texts.
- How tag suggestions are listed (existing tags from `index.json`, most used first).
- Debounce timing for autosave and search.
- Whether the slug generator transliterates Arabic titles or falls back to `post-<date>`.
