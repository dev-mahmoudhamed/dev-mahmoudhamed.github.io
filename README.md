# dev-mahmoudhamed.github.io

Personal site of Mahmoud Hamed: portfolio, writing, books and CV. Plain HTML, CSS and JavaScript with no build step, deployed to GitHub Pages by `.github/workflows/static.yml` on every push to `main`.

## Pages

| File | What it is |
| --- | --- |
| `index.html` | Home: hero with the batch-job replay, work, projects, writing, toolbox, contact |
| `blog.html` | All posts, filterable by tag (`blog.html?tag=Go`) |
| `post.html` | Renders one post from `posts/<slug>.md` (`post.html?slug=...`) |
| `admin.html` | Hidden editor for writing and publishing posts (not linked anywhere) |
| `books.html` | Books grouped by subject |
| `cv.html` | Printable CV (use the browser's Print, Save as PDF) |
| `404.html` | Served by GitHub Pages for unknown paths |

## Publish a post

Open `/admin.html` and sign in with a fine-grained GitHub token limited to this repository, with "Contents: Read and write". The editor saves each action as one commit to `main`.

Posts live in `posts/index.json` (the list: title, date, tags, summary, published or draft) and `posts/<slug>.md` (the body, Markdown). Images go in `posts/images/<slug>/`. Drafts are hidden from the site but visible in the public repo.

## Run locally

```sh
python -m http.server 8000
```

Then open http://localhost:8000.

## Design notes

- Colours live as tokens at the top of `assets/css/styles.css`; dark mode overrides them under `:root[data-theme='dark']`.
- The theme follows the system until a visitor picks one with the toggle (stored as `mh-theme` in localStorage).
- Type: Geist for everything, Geist Mono for code and timings.
- `assets/og.png` is the link-preview image (1200 × 630).

## Tests

```sh
node --test "tests/*.test.mjs"
```

To try the editor without touching the real repo, run the fake GitHub server with `node tests/fake-github.mjs`, then in the browser console on `http://127.0.0.1:<port>/admin.html` run `localStorage['mh-admin-api'] = 'http://127.0.0.1:8787'` and sign in with the token `test-token`.
