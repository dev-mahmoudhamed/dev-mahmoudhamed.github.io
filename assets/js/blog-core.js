// Pure helpers shared by the public pages, the admin page and the tests. No DOM, no network.

/** @typedef {{ slug: string, title: string, date: string, tags: string[], summary: string,
 *   status: 'published' | 'draft', minutes: number, updated: string }} PostEntry */
/** @typedef {{ posts: PostEntry[] }} PostIndex */

export const SITE = 'https://dev-mahmoudhamed.github.io';

export function slugify(title) {
  return String(title || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

export function uniqueSlug(base, taken, date) {
  const root = base || `post-${date}`;
  let slug = root;
  for (let n = 2; taken.includes(slug); n++) slug = `${root}-${n}`;
  return slug;
}

export function readingMinutes(markdown) {
  const words = String(markdown || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 220));
}

// Drafts with no date first, then newest first.
const byDate = (a, b) => (a.date === '' ? -1 : 0) - (b.date === '' ? -1 : 0) || b.date.localeCompare(a.date);

export function upsertPost(index, entry) {
  const posts = index.posts.filter(p => p.slug !== entry.slug).concat({ ...entry });
  return { ...index, posts: posts.sort(byDate) };
}

export function removePost(index, slug) {
  return { ...index, posts: index.posts.filter(p => p.slug !== slug) };
}

export function publicPosts(index) {
  return (index.posts || []).filter(p => p.status === 'published').sort(byDate);
}

export function postUrl(slug) {
  return `${SITE}/post.html?slug=${encodeURIComponent(slug)}`;
}

const sitemapLine = url => `  <url><loc>${url.replace(/&/g, '&amp;')}</loc></url>\n`;

export function sitemapAdd(xml, url) {
  const line = sitemapLine(url);
  if (xml.includes(line)) return xml;
  return xml.replace('</urlset>', line + '</urlset>');
}

export function sitemapRemove(xml, url) {
  return xml.replace(sitemapLine(url), '');
}

export function stringifyIndex(index) {
  return JSON.stringify(index, null, 2) + '\n';
}

// Repo image paths a post's Markdown points at, in order, without repeats.
export function imagePaths(markdown) {
  return [...new Set([...String(markdown || '').matchAll(/!\[[^\]]*\]\((posts\/images\/[^)\s]+)/g)].map((m) => m[1]))];
}
