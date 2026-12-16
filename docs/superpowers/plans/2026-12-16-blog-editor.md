# Blog Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A hidden `/admin.html` page where Mahmoud signs in with a GitHub token and writes, edits, drafts, publishes, unpublishes and deletes blog posts that are saved straight into the site repo.

**Architecture:** Posts move from `posts/posts.js` to `posts/index.json` plus one Markdown file per post. Public pages read those files and render them with `marked` and DOMPurify. The admin page (ES modules, no build step) uses Tiptap for editing and the GitHub Git Data API to save each action as a single commit. A local fake GitHub server lets the API client and the admin page be tested without the real repo or a real token.

**Tech Stack:** Plain HTML/CSS/JS (ES modules), Tiptap, marked, DOMPurify (all pinned, loaded from a CDN), GitHub REST API, Node 24 built-in test runner (`node --test`) for tests only.

**Spec:** `docs/superpowers/specs/2026-12-16-blog-editor-design.md` (read it before starting; this plan does not repeat its UI descriptions).

## Global Constraints

- No build step and no npm dependencies for the site. CDN imports must use exact pinned versions in the URL (e.g. `marked@15.0.7`, never `marked@15` or `latest`). Tests use only Node built-ins.
- No server code ships with the site. Explicitly no Cloudflare Worker.
- Repo constants: owner `dev-mahmoudhamed`, repo `dev-mahmoudhamed.github.io`, branch `main`, site origin `https://dev-mahmoudhamed.github.io`.
- Token: `localStorage` key `mh-admin-token`, sent only to the API base (`https://api.github.com`; a local override is allowed only on `localhost`/`127.0.0.1`, see Task 4).
- Commit messages exactly: `Draft: <title> [skip ci]`, `Publish: <title>`, `Unpublish: <title>`, `Delete: <title>`.
- Reading time: `max(1, ceil(words / 220))`, same as today.
- Images: resize to max width 1600 px; JPEG/PNG re-encoded as WebP quality 0.85; GIF and SVG as they are; reject over 5 MB after resizing. Path `posts/images/<slug>/<timestamp>-<safe-name>.<ext>`.
- Look: reuse `assets/css/styles.css` tokens and components (`.btn`, `.btn-primary`, `.icon-btn`, `.chip`, `.num`, `.prose`, `.code`, `.tldr`, light and dark themes).
- **Do not commit.** Mahmoud's rule: nothing is committed until he says so, then only to `main`. Each task ends with a checkpoint instead of a commit step.
- Run all tests: `node --test "tests/*.test.mjs"` from the repo root. Serve the site: `python -m http.server 8766 --bind 127.0.0.1`.

## Review Focus

1. **A post or tag with quotes, `<`, `&` or Arabic text in the title or summary.** It should display as text everywhere (list, cards, admin table, meta tags) and never break HTML. Tests: Task 1 (`slugify` with Arabic falls back), Task 3 browser check with a seeded post titled `Tips & tricks: <dialog> "quoted" — دوّن`.
2. **Someone edits a post on GitHub (or on another device) while the editor has it open, then Mahmoud presses Update.** The editor should stop with the conflict message, not overwrite. Test: Task 4 `commit rejects when an expected sha changed`; Task 7 browser check using the fake server's edit endpoint.
3. **The token expires mid-session.** The next save should return to sign-in with the expired message and keep the text in the local autosave. Test: Task 4 `401 maps to bad-token`; Task 7 browser check with the fake server's `revoke` switch.
4. **A new post whose title produces an empty or taken slug** (Arabic-only title, or a duplicate title). It should get `post-<date>` or a `-2` suffix, never an empty path. Test: Task 1 `uniqueSlug` tests.
5. **A post with no h2 headings, no tags, or an empty summary.** Public pages and the admin list must still render cleanly (no "undefined", no empty TOC box, no empty "In short" box). Test: Task 3 browser check with a seeded minimal post; Task 1 `publicPosts` keeps posts with empty tags.

---

## File Map

| File | Responsibility |
|---|---|
| `assets/js/blog-core.js` (new) | Pure helpers, no DOM, no network: slugs, reading time, index edits, sitemap edits. Used by public pages, admin and tests. |
| `assets/js/render.js` (new) | Markdown → safe HTML for a post (marked + DOMPurify + the site's heading/code-block markup). Used by `post.html` and the admin Preview. |
| `assets/js/github.js` (new) | GitHub API client: access check, read files, single-commit writes with conflict checks. |
| `assets/js/admin.js` (new) | Admin page: sign-in, posts list, writing screen, publish box, save/publish/unpublish/delete flows, autosave, preview. |
| `assets/js/admin-editor.js` (new) | Tiptap setup, toolbar, `/` menu, Markdown in/out, image handling. |
| `assets/css/admin.css` (new) | Admin-only styles on top of `styles.css`. |
| `admin.html` (new) | Admin page shell. `noindex`, not linked. |
| `assets/js/main.js` (modify) | Becomes an ES module; reads `posts/index.json` and `.md` files; uses `render.js`. |
| `index.html`, `blog.html`, `post.html` (modify) | Load `main.js` as a module; drop `posts/posts.js`. |
| `assets/css/styles.css` (modify) | Prose rules for images and tables; loading/error line. |
| `posts/index.json`, `posts/*.md` (new) | Migrated posts. `posts/posts.js` deleted. |
| `README.md` (modify) | "Publish a post" points to `/admin.html`; how to run tests and the fake server. |
| `tests/blog-core.test.mjs` (new) | Unit tests for `blog-core.js`. |
| `tests/fake-github.mjs` (new) | In-memory fake of the GitHub endpoints used; importable by tests and runnable from the CLI for browser testing. |
| `tests/github.test.mjs` (new) | Tests for `github.js` against the fake server. |

Shared types (JSDoc in `blog-core.js`):

```js
/** @typedef {{ slug: string, title: string, date: string, tags: string[], summary: string,
 *   status: 'published' | 'draft', minutes: number, updated: string }} PostEntry */
/** @typedef {{ posts: PostEntry[] }} PostIndex */
```

`date` is `YYYY-MM-DD` (empty string for a draft never published). `updated` is an ISO timestamp.

---

### Task 1: Core helpers (`blog-core.js`)

**Files:**
- Create: `assets/js/blog-core.js`
- Test: `tests/blog-core.test.mjs`

**Interfaces:**
- Produces (all named exports):
  - `slugify(title: string): string`. Lowercases, removes accents (NFKD), turns every run of characters outside `a-z0-9` into one `-`, trims `-`, and cuts to 60 characters without leaving a trailing `-`. Returns `''` when nothing is left (e.g. an Arabic-only title).
  - `uniqueSlug(base: string, taken: string[], date: string): string`. Uses `post-<date>` when `base` is empty, then appends `-2`, `-3`, … until the result is not in `taken`.
  - `readingMinutes(markdown: string): number`
  - `upsertPost(index: PostIndex, entry: PostEntry): PostIndex` — new object; replaces the entry with the same slug or adds it; posts sorted by `date` desc, drafts with empty date first.
  - `removePost(index: PostIndex, slug: string): PostIndex`
  - `publicPosts(index: PostIndex): PostEntry[]` — only `published`, sorted by `date` desc.
  - `postUrl(slug: string): string` → `https://dev-mahmoudhamed.github.io/post.html?slug=<encoded slug>`
  - `sitemapAdd(xml: string, url: string): string` — inserts `  <url><loc>URL</loc></url>` before `</urlset>` if absent (XML-escape `&` as `&amp;`); unchanged if present.
  - `sitemapRemove(xml: string, url: string): string` — removes that `<url>` line if present.
  - `stringifyIndex(index: PostIndex): string` — `JSON.stringify(index, null, 2) + '\n'` (stable diffs).

- [ ] **Step 1: Write the failing tests** in `tests/blog-core.test.mjs` (import from `../assets/js/blog-core.js`):
  - `slugify('Cutting a Legacy .NET Batch Job from 25 Minutes to 20 Seconds')` === `'cutting-a-legacy-net-batch-job-from-25-minutes-to-20-seconds'`
  - `slugify('Café — naïve résumé!')` === `'cafe-naive-resume'`
  - `slugify('دوّن')` === `''`
  - `slugify('a'.repeat(59) + ' bc')` has length ≤ 60 and does not end with `-`
  - `uniqueSlug('', [], '2026-12-16')` === `'post-2026-12-16'`
  - `uniqueSlug('notes', ['notes', 'notes-2'], '2026-12-16')` === `'notes-3'`
  - `readingMinutes('')` === 1; `readingMinutes(Array(441).fill('w').join(' '))` === 3
  - `upsertPost` adds a new entry, replaces an existing slug without duplicating it, does not mutate its input, and orders `[draft with '' date, 2026-11-18, 2026-10-12]`
  - `removePost` removes only the given slug
  - `publicPosts` drops drafts and keeps a published post whose `tags` is `[]`
  - `sitemapAdd` on the current `sitemap.xml` text adds one line before `</urlset>`; calling it twice adds it once; `sitemapRemove` restores the original text exactly
  - `postUrl('a b')` === `'https://dev-mahmoudhamed.github.io/post.html?slug=a%20b'`

- [ ] **Step 2: Run the tests and see them fail**
  Run: `node --test tests/blog-core.test.mjs`
  Expected: FAIL (module not found).

- [ ] **Step 3: Implement `assets/js/blog-core.js`** with the exports above (ES module, no imports, no DOM).

- [ ] **Step 4: Run the tests and see them pass**
  Run: `node --test tests/blog-core.test.mjs`
  Expected: all PASS.

- [ ] **Step 5: Checkpoint.** Show the diff. No commit.

---

### Task 2: Migrate posts to `index.json` + Markdown files

**Files:**
- Create: `posts/index.json`, `posts/from-25-minutes-to-20-seconds.md`, `posts/prod-safety-guard-in-unibase.md`, `posts/one-xunit-pipeline-for-12-microservices.md`
- Scratch script (not in the repo): a one-off Node script in the session scratchpad that evaluates `posts/posts.js` with a fake `window` and writes the files.

**Interfaces:**
- Consumes: `readingMinutes`, `stringifyIndex`, `upsertPost` from Task 1.
- Produces: the data files every later task reads. Each `.md` is the post's `content` with the leading/trailing blank lines trimmed and a final newline. Each entry has `status: 'published'`, `minutes` from `readingMinutes`, `updated: '2026-12-16T00:00:00Z'`.

- [ ] **Step 1: Write and run the migration script.**
  Expected: 4 files created; `posts/index.json` has 3 entries in date order 2026-11-18, 2026-10-12, 2026-08-24.

- [ ] **Step 2: Verify the bodies match.**
  Run a one-liner that, for each post, compares `posts.js` `content.trim()` with the `.md` file's `trim()`.
  Expected: 3 × equal. (`posts/posts.js` stays until Task 3 switches the pages over.)

- [ ] **Step 3: Checkpoint.** No commit.

---

### Task 3: Public pages read the new files and render with marked

**Files:**
- Create: `assets/js/render.js`
- Modify: `assets/js/main.js` (the "Tiny Markdown renderer", "Writing lists" and "Single post" parts), `index.html`, `blog.html`, `post.html` (script tags), `assets/css/styles.css` (prose images/tables, `.loading`), `README.md`
- Delete: `posts/posts.js`

**Interfaces:**
- Consumes: `publicPosts`, `readingMinutes` from Task 1; data from Task 2.
- Produces: `renderPostHtml(markdown: string, options?: { allowBlobImages?: boolean }): string` in `assets/js/render.js`. Uses pinned `marked` (GFM on) and pinned DOMPurify, both imported as ES modules from jsDelivr. Its output must match today's markup:
  - `## 1. Title` → `<h2><span class="num" aria-hidden="true">1</span>Title</h2>` (same for `###`)
  - fenced code → `<div class="code"><div class="code-bar"><span>LANG or "code"</span><button class="copy-btn" type="button" data-copy="RAW" data-copy-label="Code copied">Copy</button></div><pre><code>ESCAPED</code></pre></div>`
  - external links get `target="_blank" rel="noopener"`
  - DOMPurify keeps `<u>`, `button`, `data-copy`, `data-copy-label`, `target`, `rel`, `dir`; with `allowBlobImages` it also keeps `blob:` image sources.

- [ ] **Step 1: Implement `render.js`** as above. Pick the latest stable `marked` and `dompurify` versions and pin them. Verify both URLs return 200:
  Run: `curl -sI <each URL> | head -1`
  Expected: `HTTP/2 200` for both.

- [ ] **Step 2: Switch `main.js` to an ES module.**
  - Replace `renderMarkdown` and `inlineMd` with `renderPostHtml`.
  - Load posts with `fetch('posts/index.json', { cache: 'no-cache' })` → `publicPosts`.
  - Home and Writing use the entries' `minutes`, falling back to 1 if it's missing.
  - `post.html` fetches `posts/<slug>.md` (`no-cache`). A draft slug, a missing slug or a 404 shows the existing "This post does not exist" state.
  - While loading, `#postList` / `#recentPosts` / `#articleBody` show `<p class="loading">Loading…</p>`. On a network error they show `<p class="empty">Couldn't load posts. Refresh to try again.</p>`.
  - Fetch posts only when the page has `#recentPosts`, `#postList` or `#article`, so other pages (and `admin.html`, which loads `main.js` for theme, toast and copy) make no post requests.
  - The TOC, share links, post nav, filters, search, race, theme and scroll code stay as they are.
  - `index.html`, `blog.html` and `post.html` load `<script type="module" src="assets/js/main.js"></script>` and no longer load `posts/posts.js`.

- [ ] **Step 3: Add prose styles to `styles.css`:**
  - `.prose img`: full column width, `border-radius: 10px`, `margin: 1.6em 0`
  - `.prose table`: full width, collapsed borders using `--rule`, header row on `--surface-2`, cell padding `8px 12px`. Wrap it so wide tables scroll sideways on small screens: make the renderer wrap tables in `<div class="table-wrap">` with `overflow-x: auto`.
  - `.loading`: `color: var(--ink-3)`

- [ ] **Step 4: Delete `posts/posts.js`. In `README.md`:**
  - Update the `post.html` row.
  - Replace "Publish a post" with: open `/admin.html` and sign in with a fine-grained token (only this repo, Contents read/write). The posts live in `posts/index.json` and `posts/<slug>.md`.
  - Add "Tests: `node --test "tests/*.test.mjs"`".

- [ ] **Step 5: Browser check.** Serve the site and check these in the browser pane, in light and dark mode:
  - Home cards, the Writing list (filters, search, `?tag=Go`) and each of the 3 posts look as they did before this task. That includes the numbered heading chips, the code block Copy button, the TOC and the share links.
  - `post.html?slug=nope` shows the not-found state.
  - Console has no errors.
  - Then, temporarily, add two entries to `posts/index.json` with matching `.md` files (remove both after the check):
    - A post titled `Tips & tricks: <dialog> "quoted" — دوّن` with a table, an image (`assets/og.png`), `<u>under</u>` and `<script>alert(1)</script>` in the body.
    - A minimal post with no h2, empty tags and an empty summary.
  - Expected for those two:
    - The title shows as literal text everywhere.
    - The table and image render, and `<u>` is underlined.
    - The script does not run and isn't in the DOM.
    - The minimal post shows no TOC box, no empty "In short" box and no "undefined".

- [ ] **Step 6: Checkpoint.** No commit.

---

### Task 4: GitHub client and fake GitHub server

**Files:**
- Create: `assets/js/github.js`, `tests/fake-github.mjs`, `tests/github.test.mjs`

**Interfaces:**
- Produces in `assets/js/github.js`:
  - `class GitHubError extends Error` with `code: 'bad-token' | 'wrong-user' | 'no-push' | 'conflict' | 'not-found' | 'network' | 'http'` and `status?: number`. Any 401 response maps to `bad-token`.
  - `createRepo({ token, apiBase = 'https://api.github.com', owner = 'dev-mahmoudhamed', repo = 'dev-mahmoudhamed.github.io', branch = 'main', fetchImpl = globalThis.fetch })` returns:
    - `checkAccess(): Promise<{ login: string }>`. Calls `GET /user` (the login must be `dev-mahmoudhamed`, else `wrong-user`) and `GET /repos/{owner}/{repo}` (`permissions.push` must be true, else `no-push`).
    - `readText(path): Promise<{ text: string, sha: string } | null>`. Uses `GET /repos/{o}/{r}/contents/{path}?ref={branch}`. The base64 content is decoded as UTF-8, and a 404 returns `null`.
    - `readBlob(path): Promise<Blob | null>`. Same endpoint with `Accept: application/vnd.github.raw+json`.
    - `listDir(path): Promise<string[]>`. Returns the file paths in the folder; `[]` on 404.
    - `commit({ message, changes, expect }): Promise<{ sha: string }>`:
      - `changes`: `Array<{ path: string, text?: string, base64?: string, delete?: true }>`
      - `expect`: `Record<path, string | null>`, giving each listed path's blob sha when the editor loaded it, or `null` if it must not exist yet.
      - Flow:
        1. Get the head ref.
        2. Check each path in `expect` against head (by reading contents at the head commit sha). On any mismatch, throw `conflict` and write nothing.
        3. Create a blob for each text/base64 change.
        4. Create a tree on the head commit's tree, using `sha: null` for deletes.
        5. Create a commit with the head as its parent.
        6. `PATCH refs/heads/{branch}` with `force: false`.
      - If that PATCH answers 422, repeat the whole flow once from step 1. If it fails a second time, throw `conflict`.
- Produces in `tests/fake-github.mjs`:
  - `startFakeGitHub({ files = {}, token = 'test-token', login = 'dev-mahmoudhamed', push = true, port = 0 }): Promise<FakeGitHub>`. `FakeGitHub` is `{ url: string, close(): Promise<void>, files(): Record<string, string>, commits(): Array<{ message: string, paths: string[] }>, editFile(path, text): void, revoke(): void }`.
  - The server implements exactly the endpoints `github.js` calls, keeping blobs, trees, commits and the ref in memory. Every response sends CORS headers (`Access-Control-Allow-Origin: *`, plus allowed methods and headers including `Authorization` and `Accept`) and answers `OPTIONS`. A wrong token gets 401. `editFile` makes an outside commit, to simulate an edit made elsewhere; `revoke` makes every later call return 401.
  - CLI: `node tests/fake-github.mjs` seeds `files` from the working copy's `posts/**`, `sitemap.xml` and `assets/og.png` (binary as base64). It listens on `127.0.0.1:8787` and prints the URL. `POST /__edit` with `{path, text}` and `POST /__revoke` call `editFile` and `revoke` from a browser or curl, for the browser checks in Tasks 5–9.

- [ ] **Step 1: Write the failing tests** in `tests/github.test.mjs`. Each test starts a fake server and builds a client with its `url` as `apiBase`. The tests:
  - `checkAccess returns login`.
  - `wrong token maps to bad-token`.
  - `other user maps to wrong-user`.
  - `push false maps to no-push`.
  - `readText decodes UTF-8 (Arabic text round-trips)`.
  - `readText returns null for a missing file`.
  - `commit writes two files in one commit`: `commits()` grows by exactly 1, and that commit has both paths and the exact message.
  - `commit deletes files`.
  - `commit rejects when an expected sha changed`: call `editFile` first. Expect a `conflict` error, files unchanged and no new commit.
  - `commit with expect null rejects if the file exists`.
  - `401 maps to bad-token after revoke`.
  - `listDir lists image files`.

- [ ] **Step 2: Run the tests and see them fail.**
  Run: `node --test tests/github.test.mjs`
  Expected: FAIL.

- [ ] **Step 3: Implement `tests/fake-github.mjs`, then `assets/js/github.js`.** Base64 encoding must work in both the browser and Node, so use `TextEncoder` and `btoa` on chunks, not `Buffer`.

- [ ] **Step 4: Run all the tests and see them pass.**
  Run: `node --test "tests/*.test.mjs"`
  Expected: all PASS.

- [ ] **Step 5: Checkpoint.** No commit.

---

### Task 5: Admin shell, sign-in and posts list

**Files:**
- Create: `admin.html`, `assets/js/admin.js`, `assets/css/admin.css`

**Interfaces:**
- Consumes: `createRepo`, `GitHubError` (Task 4); `upsertPost`, `removePost`, `sitemapRemove`, `postUrl`, `stringifyIndex` (Task 1).
- Produces:
  - In `admin.js`, the module-level state `{ repo, index, indexSha, sitemapSha }` and the helper `api()`, which returns the client built from the token. The API base is `https://api.github.com`, except when `location.hostname` is `localhost` or `127.0.0.1` and `localStorage['mh-admin-api']` is set; then that value is used.
  - `showScreen(name: 'signin' | 'list' | 'write')`. Tasks 6–9 add to the `write` screen.

- [ ] **Step 1: Build `admin.html`.**
  - The head is the same as the other pages (fonts, theme script, `styles.css`) plus `admin.css`, and has `<meta name="robots" content="noindex">`.
  - It has three `<section data-screen>` blocks and loads `<script type="module" src="assets/js/admin.js">`.
  - A header with the brand mark and theme toggle, like the other pages, and the `#toast` element.
  - It loads `main.js` as a module too, for theme, toast and copy.
  - No analytics and no other third-party scripts.

- [ ] **Step 2: Build the sign-in screen.**
  - One field to paste the token, the "How to create the token" help from the spec, and a Sign in button.
  - On submit, run `checkAccess()` and show a plain-language message for each error code:
    - `bad-token`: "That token didn't work. Check you copied all of it."
    - `wrong-user`: "This token belongs to another GitHub account."
    - `no-push`: "This token can't change the site repo. Give it Contents: Read and write."
    - `network`: "Couldn't reach GitHub. Check your connection."
  - On success, store the token and open `list`. On load, if a token is stored, verify it and go straight to `list`.
  - The expired-token message, "Your token expired or was revoked. Paste a new one.", is shown whenever any later call throws `bad-token`.

- [ ] **Step 3: Build the posts list** as the spec's shared list screen:
  - Load `posts/index.json` through `readText` and keep its sha.
  - Header: "Signed in as dev-mahmoudhamed", Sign out (clears the token and goes to `signin`) and "+ New post".
  - Filter tabs All / Published / Drafts with counts, and a search box over title, summary and tags.
  - Table rows show title, status pill, date and actions:
    - Edit opens `write`; Task 6 fills it in.
    - View opens `postUrl` in a new tab, for published posts only.
    - The ⋯ menu has "Move to drafts" (published posts only) and "Delete…".
  - Every user string goes in through `textContent`, not `innerHTML`.

- [ ] **Step 4: Wire "Move to drafts" and "Delete…"** through `repo.commit`.
  - **Move to drafts** changes `index.json` (status `draft`) and `sitemap.xml` (`sitemapRemove`) and uses the message `Unpublish: <title>`.
  - **Delete** asks for confirmation first: "Delete "<title>"? This removes the post and its images from the site. It can't be undone here." It then removes:
    - `posts/<slug>.md`
    - every path from `listDir('posts/images/<slug>')`
    - the post's entry in the index
    - its sitemap URL

    The message is `Delete: <title>`.
  - **Before each commit**, re-read `index.json` and `sitemap.xml`, apply the change to the fresh copies, and pass the fresh shas in `expect`.
  - On `conflict`, show "This post changed elsewhere since you opened it." with Reload.
  - On success, refresh the list and show a toast.

- [ ] **Step 5: Style `admin.css`** to match the mockup: table, tabs, menu, status pills (`published` uses `--ok-soft`/`--ok`, `draft` uses `--marker-soft`), in light and dark mode.

- [ ] **Step 6: Browser check with the fake server.**
  - Run `node tests/fake-github.mjs` in the background and serve the site.
  - In the admin page's console, set `localStorage['mh-admin-api'] = 'http://127.0.0.1:8787'`.
  - Then:
    - Sign in with `wrong` → error message. Sign in with `test-token` → the list shows the 3 posts.
    - The tabs, search and View link work.
    - "Move to drafts" on one post → the fake server shows one commit `Unpublish: …` with `posts/index.json` and `sitemap.xml`.
    - Delete a post → one commit `Delete: …`, and the `.md` file is gone.
    - `curl -X POST 127.0.0.1:8787/__revoke`, then any action → back on sign-in with the expired message.
  - Restart the fake server afterwards.

- [ ] **Step 7: Checkpoint.** No commit.

---

### Task 6: Writing screen with Tiptap

**Files:**
- Create: `assets/js/admin-editor.js`
- Modify: `admin.html` (write screen markup), `assets/js/admin.js` (open a post into the editor), `assets/css/admin.css`

**Interfaces:**
- Consumes: `readText`, `readBlob` (Task 4).
- Produces in `admin-editor.js`: `createEditor({ element: HTMLElement, toolbar: HTMLElement, markdown: string, readImage: (path: string) => Promise<Blob | null>, onChange: () => void }): Promise<EditorApi>`.
  - `EditorApi.getMarkdown(slug: string): { markdown: string, images: Array<{ path: string, base64: string }> }` replaces pending image blob URLs with their final `posts/images/<slug>/…` paths and returns those images for upload. It's filled in by Task 8; for now it returns `images: []`.
  - `EditorApi.getPreviewMarkdown(): string` keeps blob URLs.
  - `EditorApi.setMarkdown(md: string): void`, `EditorApi.markImagesSaved(): void`, `EditorApi.focus(): void`, `EditorApi.destroy(): void`.

- [ ] **Step 1: Load Tiptap as ES modules** from a CDN with exact pinned versions:
  - core, starter kit, underline, link, image, table (+ row, cell, header) and a Markdown extension that works with that Tiptap version.
  - All imports must resolve to the same ProseMirror copies. With esm.sh, use one shared `?deps=` or a bundle, so there aren't two ProseMirror instances.
  - Verify in the browser console that there are no "multiple versions of prosemirror" errors.

- [ ] **Step 2: Build the editor:**
  - Title field above the body.
  - The full pinned toolbar from the spec, in that exact order. It stays fixed to the top on scroll, every button shows an active state and a tooltip with its shortcut, and undo/redo are disabled when there's nothing to undo or redo.
  - The `/` insert menu on an empty line: image, code block, table, quote, divider, bulleted list. Arrow keys and Enter choose; Esc closes.
  - A code block language picker with: plain, csharp, typescript, javascript, sql, json, yaml, bash, go, html, css. The language is saved as the fence info string.
  - `dir="auto"` on paragraphs and headings.
  - Underline is saved as `<u>…</u>`.
  - The writing column uses `.prose` styles, so it looks like the article.

- [ ] **Step 3: Write a Markdown round-trip check.** Load each of the 3 migrated posts into the editor and call `getMarkdown(slug).markdown`. The rendered output (`renderPostHtml`) of the original and of the round-tripped Markdown must produce the same text content and the same heading/code/list structure. Run it as a console snippet; the expected result is 3 × "same".

- [ ] **Step 4: Open posts in the editor.**
  - Edit in the list → `readText('posts/<slug>.md')` (keep its sha) → `createEditor`.
  - Images whose `src` starts with `posts/images/` load through `readImage` into blob URLs. The editor keeps the blob → path map so that `getMarkdown` writes the original path back.
  - "+ New post" opens an empty editor.

- [ ] **Step 5: Browser check with the fake server.**
  - Every toolbar button and `/` menu item works.
  - Arabic text lines up to the right.
  - The editor looks right in light and dark mode.
  - The round-trip check from Step 3 passes.

- [ ] **Step 6: Checkpoint.** No commit.

---

### Task 7: Save draft, Publish/Update, publish box and autosave

**Files:**
- Modify: `assets/js/admin.js`, `admin.html`, `assets/css/admin.css`

**Interfaces:**
- Consumes: `EditorApi` (Task 6); `slugify`, `uniqueSlug`, `readingMinutes`, `upsertPost`, `sitemapAdd`, `postUrl`, `stringifyIndex` (Task 1); `commit` (Task 4).
- Produces: `savePost(mode: 'draft' | 'publish'): Promise<void>`, and the autosave key format `mh-admin-autosave:<slug or "new">` with the value `{ title, markdown, meta: { slug, date, tags, summary }, savedAt }`.

- [ ] **Step 1: Build the top bar.**
  - Controls: ← Posts, status pill, save state, Preview, ⚙, Save draft and Publish…
  - Save draft shows only for drafts and new posts, and Ctrl/Cmd+S triggers it.
  - For a published post, Publish… reads "Update", and Ctrl/Cmd+S does nothing except show the toast "Press Update to publish changes".
  - Save-state text is one of: "Saved on this device", "Saved to GitHub <relative time>", "Unsaved changes".

- [ ] **Step 2: Build the publish box.** It's opened by Publish… and by ⚙, and has these fields:
  - **Summary:** with a counter out of 160.
  - **Tags:** chips. Suggestions are the existing tags from `index.json`, most used first.
  - **Link:** the slug. It's prefilled from `uniqueSlug(slugify(title), otherSlugs, today)`, can be edited until the post is first published, and is read-only after that.
  - **Date:** defaults to today on first publish.

  Buttons:
  - From Publish…, the box shows Cancel and "Publish now" ("Update now" for a published post).
  - From ⚙, it shows Cancel and Save, which updates the fields locally only.

  Validation:
  - The title must not be empty.
  - The slug must match `^[a-z0-9-]+$` and must not belong to another post.
  - When summary or tags are empty, the box shows a warning, not a block.

- [ ] **Step 3: Implement `savePost`.**
  - Re-read `index.json`, `sitemap.xml` and the post's `.md`, as in Task 5.
  - Build the entry: `minutes` from `readingMinutes`, `updated` set to now, and `status` as `draft` for a draft or `published` for a publish.
  - Call `commit` with:
    - **Draft:** `.md` + `index.json` + images, message `Draft: <title> [skip ci]`.
    - **Publish or Update:** those files plus `sitemap.xml` (via `sitemapAdd`), message `Publish: <title>`.
    - `expect`: the post's `.md` sha from when it was opened (`null` for a new post) and the fresh `index.json`/`sitemap.xml` shas.
  - After a successful commit:
    - Call `markImagesSaved()` and clear the autosave.
    - Update the shas and the status.
    - After a publish, show the green notice "Published. It'll be live at /post.html?slug=<slug> in about a minute." with a "View on site" button.
  - Errors:
    - `conflict`: show the conflict message with "Reload" (after a confirm) and "Copy my text", which copies the Markdown.
    - `bad-token`: go back to sign-in. The autosave keeps the text.

- [ ] **Step 4: Implement autosave.**
  - Write to `localStorage` 2 seconds after the last change, and on `visibilitychange` to hidden.
  - When a post opens and its autosave `savedAt` is newer than the post's `updated`, show the prompt "Restore your unsaved changes?". If the autosave contains blob image URLs, add "Images added since your last save need to be added again", and remove those image nodes when restoring.
  - Leaving with unsaved changes asks for confirmation: ← Posts uses an in-page confirm, and closing the tab uses `beforeunload`.

- [ ] **Step 5: Browser check with the fake server.** Each item lists what to do, then the expected result.
  1. **New post:** type a title and body, then Save draft. → One commit with the exact `[skip ci]` message. The list shows it as a Draft.
  2. **Reload the page.** → The draft opens from GitHub.
  3. **Type, then close and reopen the tab.** → The restore prompt appears.
  4. **Publish.** → One commit `Publish: …` containing `.md`, `index.json` and `sitemap.xml`. The notice appears.
  5. **Edit the published post.** → Save draft is hidden, and Ctrl+S shows the toast.
  6. **Conflict:** `curl -X POST 127.0.0.1:8787/__edit -d '{"path":"posts/<slug>.md","text":"x"}'`, then Update. → The conflict message appears, and the fake repo still has `x`.
  7. **Expired token:** `curl -X POST 127.0.0.1:8787/__revoke`, then Update. → Back on sign-in, and the autosave still holds the text.
  8. **Arabic-only title:** gets the slug `post-<today>`.
  9. **Duplicate title:** gets `-2`.

- [ ] **Step 6: Checkpoint.** No commit.

---

### Task 8: Images

**Files:**
- Modify: `assets/js/admin-editor.js`, `assets/css/admin.css`

**Interfaces:**
- Consumes: `createEditor` internals (Task 6).
- Produces: `prepareImage(file: File): Promise<{ blob: Blob, ext: 'webp' | 'gif' | 'svg' | 'png' | 'jpg' }>` exported from `admin-editor.js`. It throws `Error('too-big')` when the result is over 5 MB and `Error('not-image')` for files that aren't images. `getMarkdown(slug)` now returns real `images`.

- [ ] **Step 1: Implement `prepareImage`** with the values from Global Constraints. Resize with canvas and `toBlob('image/webp', 0.85)`. If the browser can't encode WebP, keep the original format.

- [ ] **Step 2: Insert images** from the toolbar button, the `/` menu, paste and drag-and-drop.
  - Show the image right away from a blob URL with an uploading look: dimmed, with a small "Not saved yet" label.
  - Ask for alt text in a small box. It can be empty, with the hint "Describe the image for screen readers".
  - Record each pending image as `{ blobUrl, name: <timestamp>-<safe-name>.<ext>, blob }`. `safe-name` is the file name passed through `slugify`, or `image` if that comes out empty.

- [ ] **Step 3: Implement `getMarkdown(slug)` and `markImagesSaved()`.** `getMarkdown` replaces each pending blob URL with `posts/images/<slug>/<name>` and returns `{ path, base64 }` for each pending image. `markImagesSaved` moves pending images into the saved blob → path map.

- [ ] **Step 4: Browser check with the fake server.**
  - Paste a large PNG (over 1600 px wide) and a GIF, then Save draft. → One commit containing both images under `posts/images/<slug>/`. The PNG became WebP with width ≤ 1600, and the GIF is unchanged.
  - Reopen the post. → The images show (loaded through `readBlob`).
  - Add a 6 MB-after-resize image, or fake it by lowering the limit in the console. → The message "That image is too big (over 5 MB). Try a smaller one." appears.
  - Delete the post. → Its image files are removed in the same `Delete:` commit.

- [ ] **Step 5: Checkpoint.** No commit.

---

### Task 9: Preview and final pass

**Files:**
- Modify: `assets/js/admin.js`, `admin.html`, `assets/css/admin.css`

**Interfaces:**
- Consumes: `renderPostHtml(md, { allowBlobImages: true })` (Task 3); `getPreviewMarkdown()` (Task 6).

- [ ] **Step 1: Build the Preview overlay.**
  - It's full width and shows the title, meta (date, reading time, tags), the "In short" box (only when a summary is set) and the body, using the same classes as `post.html`.
  - Esc or a Close button closes it.
  - No network calls.

- [ ] **Step 2: Do the final check across everything.**
  - `node --test "tests/*.test.mjs"` → all pass.
  - Public pages, checked against the migrated data: home, Writing, the 3 posts, not-found, light and dark mode, and a mobile width (375 px). No console errors.
  - Admin, checked with the fake server: the whole flow once more on a 768 px width. The list must be usable, and the writing screen must work with a toolbar that scrolls sideways.
  - `admin.html` is not linked from any page: `grep -n "admin.html" *.html` matches only `admin.html` itself.
  - With DevTools Network filtered by `Authorization`, the token appears only on API requests.

- [ ] **Step 3: Write the hand-over notes for Mahmoud** in the final message, not in a file:
  1. Turn off Pages on `UniversityAPIs` and `Will_UI`.
  2. Create a fine-grained token: only this repository; Contents Read and write; expiry up to 1 year.
  3. After he says to commit and push, open `https://dev-mahmoudhamed.github.io/admin.html` and sign in. Since that is the real repo with his own token, he signs in himself.

- [ ] **Step 4: Checkpoint.** Show the full diff summary. No commit until Mahmoud says so.
