import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  slugify, uniqueSlug, readingMinutes, upsertPost, removePost, publicPosts,
  postUrl, sitemapAdd, sitemapRemove, stringifyIndex, imagePaths,
} from '../assets/js/blog-core.js';

const entry = (slug, date, status = 'published', extra = {}) => ({
  slug, title: slug, date, tags: ['Go'], summary: 's', status, minutes: 1, updated: '2026-12-16T00:00:00Z', ...extra,
});

test('slugify makes a link from an English title', () => {
  assert.equal(slugify('Cutting a Legacy .NET Batch Job from 25 Minutes to 20 Seconds'),
    'cutting-a-legacy-net-batch-job-from-25-minutes-to-20-seconds');
});

test('slugify removes accents and punctuation', () => {
  assert.equal(slugify('Café — naïve résumé!'), 'cafe-naive-resume');
});

test('slugify returns empty for an Arabic-only title', () => {
  assert.equal(slugify('دوّن'), '');
});

test('slugify cuts to 60 characters without a trailing dash', () => {
  const s = slugify('a'.repeat(59) + ' bc');
  assert.ok(s.length <= 60);
  assert.ok(!s.endsWith('-'));
});

test('uniqueSlug falls back to post-<date> when empty', () => {
  assert.equal(uniqueSlug('', [], '2026-12-16'), 'post-2026-12-16');
});

test('uniqueSlug adds a number when taken', () => {
  assert.equal(uniqueSlug('notes', ['notes', 'notes-2'], '2026-12-16'), 'notes-3');
});

test('readingMinutes is at least 1 and rounds up per 220 words', () => {
  assert.equal(readingMinutes(''), 1);
  assert.equal(readingMinutes(Array(441).fill('w').join(' ')), 3);
});

test('upsertPost adds, replaces, sorts and does not mutate', () => {
  const index = { posts: [entry('b', '2026-10-12')] };
  const added = upsertPost(index, entry('a', '2026-11-18'));
  assert.equal(index.posts.length, 1);
  const withDraft = upsertPost(added, entry('d', '', 'draft'));
  assert.deepEqual(withDraft.posts.map(p => p.slug), ['d', 'a', 'b']);
  const replaced = upsertPost(withDraft, entry('a', '2026-11-18', 'published', { title: 'New' }));
  assert.equal(replaced.posts.length, 3);
  assert.equal(replaced.posts.find(p => p.slug === 'a').title, 'New');
});

test('removePost removes only the given slug', () => {
  const index = { posts: [entry('a', '2026-11-18'), entry('b', '2026-10-12')] };
  assert.deepEqual(removePost(index, 'a').posts.map(p => p.slug), ['b']);
});

test('publicPosts drops drafts and keeps posts with no tags', () => {
  const index = { posts: [entry('d', '', 'draft'), entry('b', '2026-10-12', 'published', { tags: [] }), entry('a', '2026-11-18')] };
  assert.deepEqual(publicPosts(index).map(p => p.slug), ['a', 'b']);
});

test('sitemapAdd adds once and sitemapRemove restores the original', () => {
  const xml = readFileSync(new URL('../sitemap.xml', import.meta.url), 'utf8');
  const url = postUrl('new-post');
  const once = sitemapAdd(xml, url);
  assert.equal(once.split('\n').length, xml.split('\n').length + 1);
  assert.ok(once.includes(`  <url><loc>${url}</loc></url>\n</urlset>`));
  assert.equal(sitemapAdd(once, url), once);
  assert.equal(sitemapRemove(once, url), xml);
});

test('postUrl encodes the slug', () => {
  assert.equal(postUrl('a b'), 'https://dev-mahmoudhamed.github.io/post.html?slug=a%20b');
});

test('stringifyIndex is pretty JSON with a final newline', () => {
  assert.equal(stringifyIndex({ posts: [] }), '{\n  "posts": []\n}\n');
});

test('imagePaths lists the repo images a post references', () => {
  const md = 'x ![a](posts/images/b/1.webp) y\n\n![](posts/images/a/2.gif)\n\n![ext](https://e.com/x.png)\n\n![a](posts/images/b/1.webp)\n';
  assert.deepEqual(imagePaths(md), ['posts/images/b/1.webp', 'posts/images/a/2.gif']);
});
