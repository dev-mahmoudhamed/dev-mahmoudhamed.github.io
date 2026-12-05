# dev-mahmoudhamed.github.io

Personal site of Mahmoud Hamed: portfolio, writing, books and CV. Plain HTML, CSS and JavaScript with no build step, deployed to GitHub Pages by `.github/workflows/static.yml` on every push to `main`.

## Pages

| File | What it is |
| --- | --- |
| `index.html` | Home: hero with the batch-job replay, work, projects, writing, toolbox, contact |
| `blog.html` | All posts, filterable by tag (`blog.html?tag=Go`) |
| `post.html` | Renders one post from `posts/posts.js` (`post.html?slug=...`) |
| `books.html` | Books grouped by subject |
| `cv.html` | Printable CV (use the browser's Print, Save as PDF) |
| `404.html` | Served by GitHub Pages for unknown paths |

## Publish a post

1. Add an object to the top of `window.BLOG_POSTS` in `posts/posts.js` with a unique `slug`, `title`, `date` (`YYYY-MM-DD`), `tags`, `summary` and Markdown `content`.
2. Add the post URL to `sitemap.xml`.

The renderer supports `##`/`###` headings, paragraphs, `-` and `1.` lists, `>` quotes, fenced code blocks, links, `**bold**`, `*italic*` and `` `code` ``.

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
