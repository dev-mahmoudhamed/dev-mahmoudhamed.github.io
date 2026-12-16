// Tiptap editor for the admin page: toolbar, "/" insert menu, Markdown in and out, images.
// Every import pins the same exact versions of core, pm and marked, so esm.sh can't mix in other copies.
import { Editor, Extension } from 'https://esm.sh/@tiptap/core@3.35.2?deps=@tiptap/core@3.35.2,@tiptap/pm@3.35.2,marked@17.0.6&target=es2022';
import StarterKit from 'https://esm.sh/@tiptap/starter-kit@3.35.2?deps=@tiptap/core@3.35.2,@tiptap/pm@3.35.2,marked@17.0.6&target=es2022';
import Image from 'https://esm.sh/@tiptap/extension-image@3.35.2?deps=@tiptap/core@3.35.2,@tiptap/pm@3.35.2,marked@17.0.6&target=es2022';
import { TableKit } from 'https://esm.sh/@tiptap/extension-table@3.35.2?deps=@tiptap/core@3.35.2,@tiptap/pm@3.35.2,marked@17.0.6&target=es2022';
import { Markdown } from 'https://esm.sh/@tiptap/markdown@3.35.2?deps=@tiptap/core@3.35.2,@tiptap/pm@3.35.2,marked@17.0.6&target=es2022';
import { Placeholder } from 'https://esm.sh/@tiptap/extensions@3.35.2?deps=@tiptap/core@3.35.2,@tiptap/pm@3.35.2,marked@17.0.6&target=es2022';
import { slugify } from './blog-core.js';
import { bytesToBase64 } from './github.js';

export const LANGUAGES = ['plain', 'csharp', 'typescript', 'javascript', 'sql', 'json', 'yaml', 'bash', 'go', 'html', 'css'];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_WIDTH = 1600;
const IMAGE_PATH = /!\[[^\]]*\]\((posts\/images\/[^)\s]+)/g;

// Paragraphs and headings pick their direction from their text, so Arabic lines align right.
const AutoDir = Extension.create({
  name: 'autoDir',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: { dir: { default: 'auto', parseHTML: () => 'auto', renderHTML: () => ({ dir: 'auto' }) } },
    }];
  },
});

/* ------------------------------------------------------------------
   Small dialogs (link address, image description)
   ------------------------------------------------------------------ */
export function ask({ title, label, value = '', hint = '', ok = 'OK' }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'box';
  dlg.innerHTML = `<form method="dialog"><h2></h2><label class="field"><span></span><input type="text"><small></small></label>
    <div class="box-actions"><button class="btn" value="cancel">Cancel</button><button class="btn btn-primary" value="ok"></button></div></form>`;
  dlg.querySelector('h2').textContent = title;
  dlg.querySelector('.field span').textContent = label;
  dlg.querySelector('.field small').textContent = hint;
  dlg.querySelector('[value="ok"]').textContent = ok;
  const input = dlg.querySelector('input');
  input.value = value;
  document.body.append(dlg);
  dlg.showModal();
  input.select();
  // Resolve on the button press (Enter submits too); 'close' covers Esc.
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok ? input.value.trim() : null);
      if (dlg.open) dlg.close();
      dlg.remove();
    };
    dlg.querySelector('form').addEventListener('submit', (e) => setTimeout(() => done((e.submitter ? e.submitter.value : 'ok') === 'ok')));
    dlg.addEventListener('close', () => done(dlg.returnValue === 'ok'));
  });
}

/* ------------------------------------------------------------------
   Images: resize, re-encode, name
   ------------------------------------------------------------------ */
export async function prepareImage(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('not-image');
  const type = file.type;
  let blob = file;
  let ext = { 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/png': 'png', 'image/webp': 'webp' }[type] || 'jpg';

  if (!['image/gif', 'image/svg+xml'].includes(type)) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_WIDTH / bitmap.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const webp = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.85));
    if (webp && webp.type === 'image/webp') {
      blob = webp;
      ext = 'webp';
    } else if (scale < 1) {
      // No WebP encoder in this browser: keep the original format, resized.
      blob = await new Promise((r) => canvas.toBlob(r, type === 'image/png' ? 'image/png' : 'image/jpeg', 0.85));
      ext = type === 'image/png' ? 'png' : 'jpg';
    }
  }
  if (blob.size > MAX_IMAGE_BYTES) throw new Error('too-big');
  return { blob, ext };
}

const imageName = (file, ext) => `${Date.now()}-${slugify(String(file.name || '').replace(/\.[^.]+$/, '')) || 'image'}.${ext}`;

/* ------------------------------------------------------------------
   Toolbar definition (order is the spec's)
   ------------------------------------------------------------------ */
const ICON = {
  bold: '<b>B</b>', italic: '<i>I</i>', underline: '<u>U</u>', strike: '<s>S</s>', code: '<span class="mono">&lt;/&gt;</span>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>',
  bullet: '<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg>',
  ordered: '<svg viewBox="0 0 24 24"><path d="M10 6h10M10 12h10M10 18h10M4 4h1v4M4 18h2l-2-2.5a1 1 0 1 1 2-1"/></svg>',
  quote: '<svg viewBox="0 0 24 24"><path d="M7 7h4v4c0 3-2 5-4 5M15 7h4v4c0 3-2 5-4 5"/></svg>',
  codeBlock: '<svg viewBox="0 0 24 24"><path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
  table: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/></svg>',
  divider: '<svg viewBox="0 0 24 24"><path d="M3 12h18"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/></svg>',
};
const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

/* ------------------------------------------------------------------
   createEditor
   ------------------------------------------------------------------ */
export async function createEditor({ element, toolbar, markdown, readImage, onChange }) {
  const saved = new Map();   // blob URL -> repo path, for images already on GitHub
  const pending = new Map(); // blob URL -> { name, blob }, for images added since the last save

  // Images already in the repo load through the API (drafts' images are not on the live site).
  const loadImages = async (md) => {
    const paths = [...new Set([...md.matchAll(IMAGE_PATH)].map((m) => m[1]))];
    await Promise.all(paths.map(async (path) => {
      const blob = await readImage(path).catch(() => null);
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      saved.set(url, path);
      md = md.split(`](${path}`).join(`](${url}`);
    }));
    return md;
  };

  let slash = null; // the open "/" menu: { from, items, index, el }

  const editor = new Editor({
    element,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      Image.configure({ inline: false }),
      TableKit.configure({ table: { resizable: false } }),
      Markdown,
      AutoDir,
      Placeholder.configure({ placeholder: 'Start writing. Type / to insert an image, code block, table…' }),
    ],
    content: await loadImages(markdown || ''),
    contentType: 'markdown',
    editorProps: {
      attributes: { class: 'editor-content', 'aria-label': 'Post body', spellcheck: 'true' },
      handleKeyDown: (_view, event) => slash ? slashKey(event) : false,
      handlePaste: (_view, event) => insertFiles([...(event.clipboardData?.files || [])]),
      handleDrop: (_view, event) => insertFiles([...(event.dataTransfer?.files || [])]),
    },
    onUpdate: () => { updateSlash(); onChange(); },
    onSelectionUpdate: () => { updateSlash(); syncToolbar(); },
    onTransaction: () => syncToolbar(),
  });

  /* ---------- images ---------- */
  const imageError = (e) => {
    const msg = e.message === 'too-big' ? 'That image is too big (over 5 MB). Try a smaller one.'
      : e.message === 'not-image' ? 'That file is not an image.' : `Couldn't add the image: ${e.message}`;
    document.dispatchEvent(new CustomEvent('editor:toast', { detail: msg }));
  };

  async function addImage(file) {
    try {
      const { blob, ext } = await prepareImage(file);
      const url = URL.createObjectURL(blob);
      pending.set(url, { name: imageName(file, ext), blob });
      // Image plus an empty line after it, so the cursor moves below and the next image doesn't replace it.
      editor.chain().focus().insertContent([{ type: 'image', attrs: { src: url, alt: '' } }, { type: 'paragraph' }]).run();
      const alt = await ask({ title: 'Describe the image', label: 'Alt text', hint: 'Describe the image for screen readers', ok: 'Save' });
      if (alt) setAlt(url, alt);
      onChange();
    } catch (e) {
      imageError(e);
    }
  }

  function setAlt(src, alt) {
    const { tr } = editor.state;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'image' && node.attrs.src === src) tr.setNodeMarkup(pos, undefined, { ...node.attrs, alt });
    });
    editor.view.dispatch(tr);
  }

  function insertFiles(files) {
    const images = files.filter((f) => /^image\//.test(f.type));
    if (!images.length) return false;
    images.reduce((p, f) => p.then(() => addImage(f)), Promise.resolve());
    return true;
  }

  const pickImage = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.addEventListener('change', () => input.files[0] && addImage(input.files[0]));
    input.click();
  };

  // Pending images look "not saved yet" until the next GitHub save.
  const markPending = () => {
    element.querySelectorAll('img').forEach((img) => img.classList.toggle('is-pending', pending.has(img.getAttribute('src'))));
  };
  editor.on('transaction', markPending);

  /* ---------- link ---------- */
  async function editLink() {
    const current = editor.getAttributes('link').href || '';
    const href = await ask({ title: current ? 'Edit link' : 'Add link', label: 'Address', value: current, hint: 'Leave empty to remove the link' });
    if (href === null) return editor.commands.focus();
    if (!href) return editor.chain().focus().extendMarkRange('link').unsetLink().run();
    const url = /^(https?:|mailto:|\/|#|posts\/|[a-z0-9-]+\.html)/i.test(href) ? href : `https://${href}`;
    if (editor.state.selection.empty && !current) {
      editor.chain().focus().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href: url } }] }).run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    }
  }

  /* ---------- toolbar ---------- */
  const c = () => editor.chain().focus();
  const buttons = [
    { id: 'bold', label: 'Bold', key: `${MOD}B`, run: () => c().toggleBold().run(), active: () => editor.isActive('bold') },
    { id: 'italic', label: 'Italic', key: `${MOD}I`, run: () => c().toggleItalic().run(), active: () => editor.isActive('italic') },
    { id: 'underline', label: 'Underline', key: `${MOD}U`, run: () => c().toggleUnderline().run(), active: () => editor.isActive('underline') },
    { id: 'strike', label: 'Strikethrough', key: `${MOD}Shift+S`, run: () => c().toggleStrike().run(), active: () => editor.isActive('strike') },
    { id: 'code', label: 'Inline code', key: `${MOD}E`, run: () => c().toggleCode().run(), active: () => editor.isActive('code') },
    { id: 'link', label: 'Link', key: `${MOD}K`, run: editLink, active: () => editor.isActive('link') },
    '|',
    { id: 'bullet', label: 'Bulleted list', key: `${MOD}Shift+8`, run: () => c().toggleBulletList().run(), active: () => editor.isActive('bulletList') },
    { id: 'ordered', label: 'Numbered list', key: `${MOD}Shift+7`, run: () => c().toggleOrderedList().run(), active: () => editor.isActive('orderedList') },
    { id: 'quote', label: 'Quote', key: `${MOD}Shift+B`, run: () => c().toggleBlockquote().run(), active: () => editor.isActive('blockquote') },
    '|',
    { id: 'codeBlock', label: 'Code block', key: `${MOD}Alt+C`, run: () => c().toggleCodeBlock().run(), active: () => editor.isActive('codeBlock') },
    'lang',
    { id: 'image', label: 'Image', run: pickImage },
    { id: 'table', label: 'Table', run: () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), active: () => editor.isActive('table') },
    { id: 'divider', label: 'Divider', run: () => c().setHorizontalRule().run() },
    '|',
    { id: 'undo', label: 'Undo', key: `${MOD}Z`, run: () => c().undo().run(), enabled: () => editor.can().undo() },
    { id: 'redo', label: 'Redo', key: `${MOD}Shift+Z`, run: () => c().redo().run(), enabled: () => editor.can().redo() },
  ];

  toolbar.textContent = '';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'Formatting');

  const styleSelect = document.createElement('select');
  styleSelect.className = 'tb-select';
  styleSelect.setAttribute('aria-label', 'Text style');
  styleSelect.innerHTML = '<option value="p">Paragraph</option><option value="2">Heading 2</option><option value="3">Heading 3</option>';
  styleSelect.addEventListener('change', () => {
    if (styleSelect.value === 'p') c().setParagraph().run();
    else c().setHeading({ level: Number(styleSelect.value) }).run();
  });
  toolbar.append(styleSelect, Object.assign(document.createElement('span'), { className: 'tb-sep' }));

  const langSelect = document.createElement('select');
  langSelect.className = 'tb-select tb-lang';
  langSelect.setAttribute('aria-label', 'Code language');
  langSelect.innerHTML = LANGUAGES.map((l) => `<option value="${l}">${l}</option>`).join('');
  langSelect.addEventListener('change', () => {
    c().updateAttributes('codeBlock', { language: langSelect.value === 'plain' ? null : langSelect.value }).run();
  });

  const btnEls = new Map();
  buttons.forEach((b) => {
    if (b === '|') return toolbar.append(Object.assign(document.createElement('span'), { className: 'tb-sep' }));
    if (b === 'lang') return toolbar.append(langSelect);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'tb-btn';
    el.innerHTML = ICON[b.id];
    el.setAttribute('aria-label', b.label);
    el.title = b.key ? `${b.label} (${b.key})` : b.label;
    el.addEventListener('mousedown', (e) => e.preventDefault()); // keep the editor's selection
    el.addEventListener('click', () => b.run());
    btnEls.set(b, el);
    toolbar.append(el);
  });

  function syncToolbar() {
    btnEls.forEach((el, b) => {
      if (b.active) el.setAttribute('aria-pressed', String(b.active()));
      if (b.enabled) el.disabled = !b.enabled();
    });
    styleSelect.value = editor.isActive('heading', { level: 2 }) ? '2' : editor.isActive('heading', { level: 3 }) ? '3' : 'p';
    const inCode = editor.isActive('codeBlock');
    langSelect.disabled = !inCode;
    langSelect.value = inCode ? (editor.getAttributes('codeBlock').language || 'plain') : 'plain';
  }
  syncToolbar();

  editor.view.dom.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); editLink(); }
  });

  /* ---------- "/" insert menu ---------- */
  const SLASH_ITEMS = [
    { label: 'Image', run: pickImage },
    { label: 'Code block', run: () => c().setCodeBlock().run() },
    { label: 'Table', run: () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { label: 'Quote', run: () => c().setBlockquote().run() },
    { label: 'Divider', run: () => c().setHorizontalRule().run() },
    { label: 'Bulleted list', run: () => c().toggleBulletList().run() },
    { label: 'Numbered list', run: () => c().toggleOrderedList().run() },
  ];

  function updateSlash() {
    const { $from, empty } = editor.state.selection;
    const open = empty && $from.parent.type.name === 'paragraph' && $from.parent.textContent === '/' && $from.parentOffset === 1;
    if (!open) return closeSlash();
    if (slash) return;
    const el = document.createElement('div');
    el.className = 'menu slash-menu';
    el.setAttribute('role', 'listbox');
    SLASH_ITEMS.forEach((item, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.textContent = item.label;
      b.addEventListener('mousedown', (e) => { e.preventDefault(); chooseSlash(i); });
      el.append(b);
    });
    document.body.append(el);
    const at = editor.view.coordsAtPos($from.pos);
    el.style.position = 'absolute';
    el.style.left = `${at.left + window.scrollX}px`;
    el.style.top = `${at.bottom + window.scrollY + 6}px`;
    slash = { from: $from.pos - 1, index: 0, el };
    highlightSlash();
  }

  function highlightSlash() {
    [...slash.el.children].forEach((b, i) => b.setAttribute('aria-selected', String(i === slash.index)));
  }

  function closeSlash() {
    if (!slash) return;
    slash.el.remove();
    slash = null;
  }

  function chooseSlash(i) {
    const { from } = slash;
    closeSlash();
    editor.chain().focus().deleteRange({ from, to: from + 1 }).run();
    SLASH_ITEMS[i].run();
  }

  function slashKey(event) {
    const n = SLASH_ITEMS.length;
    if (event.key === 'ArrowDown') { slash.index = (slash.index + 1) % n; highlightSlash(); return true; }
    if (event.key === 'ArrowUp') { slash.index = (slash.index - 1 + n) % n; highlightSlash(); return true; }
    if (event.key === 'Enter') { chooseSlash(slash.index); return true; }
    if (event.key === 'Escape') { closeSlash(); return true; }
    return false;
  }

  editor.on('blur', () => setTimeout(closeSlash, 150));

  /* ---------- API ---------- */
  const replaceAll = (md, map, toPath) => {
    map.forEach((v, url) => { md = md.split(url).join(toPath(v)); });
    return md;
  };

  return {
    editor,
    // Markdown to save: blob URLs become repo paths; new images are returned for upload.
    getMarkdown(slug) {
      let md = editor.getMarkdown();
      const images = [];
      pending.forEach((img, url) => {
        if (!md.includes(url)) return; // removed from the text before saving
        const path = `posts/images/${slug}/${img.name}`;
        images.push({ path, url, blob: img.blob });
        md = md.split(url).join(path);
      });
      md = replaceAll(md, saved, (path) => path);
      return { markdown: md.replace(/\s+$/, '') + '\n', images };
    },
    // Base64 for the images returned by getMarkdown (kept apart so the markdown call stays sync).
    async encodeImages(images) {
      return Promise.all(images.map(async ({ path, blob }) => ({ path, base64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())) })));
    },
    getPreviewMarkdown: () => editor.getMarkdown(),
    // For the local autosave: saved images as repo paths, new ones stay blob URLs (dropped on restore).
    getLocalMarkdown: () => replaceAll(editor.getMarkdown(), saved, (path) => path),
    async setMarkdown(md) {
      editor.commands.setContent(await loadImages(md || ''), { contentType: 'markdown' });
    },
    // After a GitHub save: pending images now live at their repo paths.
    markImagesSaved(images) {
      images.forEach(({ url, path }) => { pending.delete(url); saved.set(url, path); });
      markPending();
    },
    hasPendingImages: () => pending.size > 0,
    // Remove images that only exist in this tab (used when restoring an autosave).
    dropBlobImages(md) {
      return md.replace(/!\[[^\]]*\]\(blob:[^)]*\)\n?/g, '');
    },
    isEmpty: () => editor.isEmpty,
    focus() {
      editor.commands.setTextSelection(editor.state.doc.content.size);
      editor.view.focus();
    },
    destroy() {
      closeSlash();
      editor.destroy();
      [...saved.keys(), ...pending.keys()].forEach((u) => URL.revokeObjectURL(u));
    },
  };
}
