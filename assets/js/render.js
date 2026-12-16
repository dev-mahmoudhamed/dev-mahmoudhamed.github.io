// Markdown -> safe HTML for a post, with the site's heading chips and code blocks.
import { Marked } from 'https://cdn.jsdelivr.net/npm/marked@18.4.2/lib/marked.esm.js';
import DOMPurify from 'https://cdn.jsdelivr.net/npm/dompurify@3.5.1/dist/purify.es.mjs';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const marked = new Marked({
  gfm: true,
  renderer: {
    heading({ tokens, depth }) {
      // "## 1. Title" gets its number as a small chip
      const html = this.parser.parseInline(tokens).replace(/^(\d+)\.\s+/, '<span class="num" aria-hidden="true">$1</span>');
      return `<h${depth} dir="auto">${html}</h${depth}>\n`;
    },
    paragraph({ tokens }) {
      return `<p dir="auto">${this.parser.parseInline(tokens)}</p>\n`;
    },
    code({ text, lang }) {
      const name = (lang || '').trim().split(/\s+/)[0] || 'code';
      return `<div class="code"><div class="code-bar"><span>${esc(name)}</span>` +
        `<button class="copy-btn" type="button" data-copy="${esc(text)}" data-copy-label="Code copied">Copy</button></div>` +
        `<pre><code>${esc(text)}</code></pre></div>\n`;
    },
    link({ href, title, tokens }) {
      const ext = /^https?:/i.test(href) ? ' target="_blank" rel="noopener"' : '';
      const t = title ? ` title="${esc(title)}"` : '';
      return `<a href="${esc(href)}"${t}${ext}>${this.parser.parseInline(tokens)}</a>`;
    },
  },
});

const SAFE_URI = /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;
const SAFE_URI_BLOB = /^(?:(?:https?|mailto|tel|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

export function renderPostHtml(markdown, options = {}) {
  const html = marked.parse(String(markdown || '').replace(/\r\n/g, '\n'))
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, '</table></div>');
  return DOMPurify.sanitize(html, {
    ADD_ATTR: ['target', 'rel', 'dir'],
    ALLOWED_URI_REGEXP: options.allowBlobImages ? SAFE_URI_BLOB : SAFE_URI,
  });
}
