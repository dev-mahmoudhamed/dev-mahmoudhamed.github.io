// Admin page: sign-in, posts list, writing screen. Every save is one commit to the site repo.
import { createRepo, GitHubError } from './github.js';
import {
  upsertPost, removePost, sitemapAdd, sitemapRemove, postUrl, stringifyIndex, slugify, uniqueSlug, readingMinutes, imagePaths,
} from './blog-core.js';

const TOKEN_KEY = 'mh-admin-token';
const INDEX = 'posts/index.json';
const SITEMAP = 'sitemap.xml';
const $ = (id) => document.getElementById(id);

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};

// Module state shared by the screens.
export const state = { repo: null, login: '', index: { posts: [] }, indexSha: null, filter: 'all', term: '' };

// The token only ever goes to api.github.com, except when trying the page locally against the fake server.
function apiBase() {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname) && store.get('mh-admin-api');
  return local || 'https://api.github.com';
}

export const api = () => state.repo;

export function showScreen(name) {
  document.querySelectorAll('[data-screen]').forEach((s) => { s.hidden = s.dataset.screen !== name; });
  const signedIn = name !== 'signin';
  $('adminWho').hidden = !signedIn;
  $('signOutBtn').hidden = !signedIn;
  window.scrollTo(0, 0);
}

let toastTimer;
export function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

export function confirmBox({ title, text, ok = 'OK', cancel = 'Cancel', danger = false }) {
  const dlg = $('confirmDialog');
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('confirmOk').textContent = ok;
  $('confirmCancel').textContent = cancel;
  $('confirmOk').classList.toggle('btn-danger', danger);
  return showDialog(dlg).then((value) => value === 'ok');
}

// Opens a <dialog> and resolves with the pressed button's value ('' for Esc).
// Resolves on the button press itself, not only on 'close' (which waits for the next frame).
export function showDialog(dlg) {
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise((resolve) => {
    const form = dlg.querySelector('form');
    const done = (value) => {
      form.removeEventListener('submit', onSubmit);
      dlg.removeEventListener('close', onClose);
      resolve(value);
    };
    const onSubmit = (e) => { if (!e.defaultPrevented) setTimeout(() => done(e.submitter ? e.submitter.value : '')); };
    const onClose = () => done(dlg.returnValue);
    form.addEventListener('submit', onSubmit);
    dlg.addEventListener('close', onClose);
  });
}

/* ------------------------------------------------------------------
   Errors
   ------------------------------------------------------------------ */
const SIGNIN_MESSAGES = {
  'bad-token': "That token didn't work. Check you copied all of it.",
  'wrong-user': 'This token belongs to another GitHub account.',
  'no-push': "This token can't change the site repo. Give it Contents: Read and write.",
  network: "Couldn't reach GitHub. Check your connection.",
};
export const EXPIRED = 'Your token expired or was revoked. Paste a new one.';
export const CONFLICT = 'This post changed elsewhere since you opened it.';

// Shared handling for any failed call after sign-in. Returns true when it was handled.
export function handleError(e) {
  if (e instanceof GitHubError && e.code === 'bad-token') {
    signOut(EXPIRED);
    return true;
  }
  if (e instanceof GitHubError && e.code === 'network') {
    toast(SIGNIN_MESSAGES.network);
    return true;
  }
  console.error(e);
  toast(`GitHub said: ${e.message}`);
  return true;
}

/* ------------------------------------------------------------------
   Sign in / out
   ------------------------------------------------------------------ */
function signinNote(text) {
  $('signinNote').textContent = text || '';
  $('signinNote').hidden = !text;
}

async function signIn(token) {
  const repo = createRepo({ token, apiBase: apiBase() });
  const { login } = await repo.checkAccess();
  state.repo = repo;
  state.login = login;
  store.set(TOKEN_KEY, token);
  $('adminWho').textContent = `Signed in as ${login}`;
  await showList();
}

export function signOut(message) {
  closeEditor();
  store.del(TOKEN_KEY);
  state.repo = null;
  $('tokenInput').value = '';
  signinNote(message);
  showScreen('signin');
}

$('signinForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = $('signinBtn');
  btn.disabled = true;
  btn.textContent = 'Checking…';
  try {
    await signIn($('tokenInput').value.trim());
  } catch (e) {
    signinNote(SIGNIN_MESSAGES[e.code] || `GitHub said: ${e.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sign in';
  }
});

$('signOutBtn').addEventListener('click', () => signOut(''));

/* ------------------------------------------------------------------
   Posts list
   ------------------------------------------------------------------ */
export function ago(iso) {
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  const min = Math.round(ms / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} hour${h > 1 ? 's' : ''} ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d > 1 ? 's' : ''} ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

const formatDate = (iso) => {
  const d = new Date(`${iso}T00:00:00`);
  return iso && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
};

export async function loadIndex() {
  const file = await api().readText(INDEX);
  state.index = file ? JSON.parse(file.text) : { posts: [] };
  state.indexSha = file ? file.sha : null;
  return state.index;
}

export async function showList() {
  showScreen('list');
  $('postRows').textContent = '';
  $('listState').hidden = false;
  $('listState').className = 'loading';
  $('listState').textContent = 'Loading…';
  try {
    await loadIndex();
  } catch (e) {
    handleError(e);
    $('listState').className = 'empty';
    $('listState').textContent = "Couldn't load posts.";
    return;
  }
  renderList();
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

function renderList() {
  const posts = state.index.posts;
  const counts = { all: posts.length, published: 0, draft: 0 };
  posts.forEach((p) => { counts[p.status] += 1; });
  document.querySelectorAll('#statusTabs .filter').forEach((b) => {
    b.querySelector('small').textContent = counts[b.dataset.status];
    b.setAttribute('aria-pressed', String(b.dataset.status === state.filter));
  });

  const term = state.term.toLowerCase();
  const shown = posts.filter((p) =>
    (state.filter === 'all' || p.status === state.filter) &&
    (!term || `${p.title} ${p.summary} ${(p.tags || []).join(' ')}`.toLowerCase().includes(term)));

  const rows = $('postRows');
  rows.textContent = '';
  shown.forEach((p) => rows.appendChild(postRow(p)));

  const note = $('listState');
  note.hidden = shown.length > 0;
  note.className = 'empty';
  note.textContent = posts.length ? 'No posts match.' : 'No posts yet. Start with "+ New post".';
}

function postRow(p) {
  const tr = el('tr');

  const titleCell = el('td', 'col-title');
  const open = el('button', 'row-title', p.title || 'Untitled');
  open.type = 'button';
  open.dir = 'auto';
  open.addEventListener('click', () => openPost(p.slug));
  const sub = el('span', 'row-sub', p.status === 'draft' ? `Edited ${ago(p.updated)}` : (p.tags || []).join(' · '));
  titleCell.append(open, sub);

  const statusCell = el('td');
  statusCell.append(el('span', `pill pill-${p.status}`, p.status === 'draft' ? 'Draft' : 'Published'));

  const dateCell = el('td', 'col-date', formatDate(p.date));

  const actions = el('td', 'col-actions');
  const edit = el('button', 'btn btn-sm', 'Edit');
  edit.type = 'button';
  edit.addEventListener('click', () => openPost(p.slug));
  actions.append(edit);
  if (p.status === 'published') {
    const view = el('a', 'btn btn-sm', 'View');
    view.href = postUrl(p.slug);
    view.target = '_blank';
    view.rel = 'noopener';
    actions.append(view);
  }
  actions.append(rowMenu(p));

  tr.append(titleCell, statusCell, dateCell, actions);
  return tr;
}

function rowMenu(p) {
  const wrap = el('div', 'menu-wrap');
  const btn = el('button', 'icon-btn menu-btn', '⋯');
  btn.type = 'button';
  btn.setAttribute('aria-label', `More actions for ${p.title}`);
  btn.setAttribute('aria-expanded', 'false');
  const menu = el('div', 'menu');
  menu.hidden = true;
  const item = (label, fn, cls) => {
    const b = el('button', cls || '', label);
    b.type = 'button';
    b.addEventListener('click', () => { closeMenus(); fn(); });
    menu.append(b);
  };
  if (p.status === 'published') {
    item('View on site', () => window.open(postUrl(p.slug), '_blank', 'noopener'));
    item('Move to drafts', () => unpublish(p.slug));
  }
  item('Delete…', () => deletePost(p.slug), 'danger');
  btn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const wasOpen = !menu.hidden;
    closeMenus();
    menu.hidden = wasOpen;
    btn.setAttribute('aria-expanded', String(!wasOpen));
  });
  wrap.append(btn, menu);
  return wrap;
}

function closeMenus() {
  document.querySelectorAll('.menu').forEach((m) => { m.hidden = true; });
  document.querySelectorAll('.menu-btn').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}
document.addEventListener('click', closeMenus);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

document.querySelectorAll('#statusTabs .filter').forEach((b) => b.addEventListener('click', () => {
  state.filter = b.dataset.status;
  renderList();
}));
$('listSearch').addEventListener('input', (e) => { state.term = e.target.value.trim(); renderList(); });

/* ------------------------------------------------------------------
   Move to drafts / Delete (one commit each)
   ------------------------------------------------------------------ */
// Fresh copies of the shared files, read right before a commit.
export async function readShared() {
  const [index, sitemap] = await Promise.all([api().readText(INDEX), api().readText(SITEMAP)]);
  return {
    index: index ? JSON.parse(index.text) : { posts: [] },
    indexSha: index ? index.sha : null,
    sitemap: sitemap ? sitemap.text : '',
    sitemapSha: sitemap ? sitemap.sha : null,
  };
}

async function conflictOnList() {
  await confirmBox({ title: 'Changed elsewhere', text: `${CONFLICT} The list will reload.`, ok: 'Reload', cancel: 'Close' });
  showList();
}

async function unpublish(slug) {
  try {
    let title = slug;
    await api().commit(async () => {
      const fresh = await readShared();
      const entry = fresh.index.posts.find((p) => p.slug === slug);
      if (!entry || entry.status !== 'published') throw new GitHubError('conflict');
      title = entry.title;
      const index = upsertPost(fresh.index, { ...entry, status: 'draft', updated: new Date().toISOString() });
      return {
        message: `Unpublish: ${entry.title}`,
        changes: [
          { path: INDEX, text: stringifyIndex(index) },
          { path: SITEMAP, text: sitemapRemove(fresh.sitemap, postUrl(slug)) },
        ],
        expect: { [INDEX]: fresh.indexSha, [SITEMAP]: fresh.sitemapSha },
      };
    });
    toast(`"${title}" moved to drafts.`);
    showList();
  } catch (e) {
    if (e.code === 'conflict') return conflictOnList();
    handleError(e);
  }
}

async function deletePost(slug) {
  const known = state.index.posts.find((p) => p.slug === slug);
  const ok = await confirmBox({
    title: 'Delete post?',
    text: `Delete "${known ? known.title : slug}"? This removes the post and its images from the site. It can't be undone here.`,
    ok: 'Delete',
    danger: true,
  });
  if (!ok) return;
  try {
    let title = slug;
    await api().commit(async () => {
      const [fresh, md] = await Promise.all([readShared(), api().readText(`posts/${slug}.md`)]);
      const entry = fresh.index.posts.find((p) => p.slug === slug);
      if (!entry) throw new GitHubError('conflict');
      title = entry.title;
      // Only images this post's own text points at: a renamed draft's images can sit in another slug's folder.
      const images = imagePaths(md ? md.text : '');
      return {
        message: `Delete: ${entry.title}`,
        changes: [
          { path: `posts/${slug}.md`, delete: true },
          ...images.map((path) => ({ path, delete: true })),
          { path: INDEX, text: stringifyIndex(removePost(fresh.index, slug)) },
          { path: SITEMAP, text: sitemapRemove(fresh.sitemap, postUrl(slug)) },
        ],
        expect: { [INDEX]: fresh.indexSha, [SITEMAP]: fresh.sitemapSha },
      };
    });
    store.del(`mh-admin-autosave:${slug}`);
    toast(`"${title}" deleted.`);
    showList();
  } catch (e) {
    if (e.code === 'conflict') return conflictOnList();
    handleError(e);
  }
}

let openPost = () => {};
let newPost = () => {};
$('newPostBtn').addEventListener('click', () => newPost());

/* ------------------------------------------------------------------
   Writing screen
   ------------------------------------------------------------------ */
const today = () => new Date().toISOString().slice(0, 10);
const AUTOSAVE = (slug) => `mh-admin-autosave:${slug || 'new'}`;
const STATUS_LABEL = { new: 'New', draft: 'Draft', published: 'Published' };

// The post being written.
const w = {
  ed: null,        // EditorApi
  slug: null,      // repo slug once saved (null for a new post)
  entry: null,     // index entry as last loaded or saved
  mdSha: null,     // blob sha of posts/<slug>.md when opened or last saved
  meta: { slug: '', date: '', tags: [], summary: '' },
  status: 'new',
  dirty: false,
  savedAt: null,   // last GitHub save in this session
  busy: false,
  timer: 0,
};

let editorModule = null;
const loadEditorModule = () => (editorModule ||= import('./admin-editor.js'));

function setSaveState(text) { $('saveState').textContent = text; }

function refreshBar() {
  const published = w.status === 'published';
  $('writeStatus').textContent = STATUS_LABEL[w.status];
  $('writeStatus').className = `pill pill-${w.status}`;
  $('saveDraftBtn').hidden = published;
  $('publishBtn').textContent = published ? 'Update' : 'Publish…';
  ['saveDraftBtn', 'publishBtn', 'previewBtn', 'settingsBtn'].forEach((id) => { $(id).disabled = w.busy; });
}

function savedLabel() {
  if (w.busy) return;
  if (w.dirty) return;
  setSaveState(w.savedAt ? `Saved to GitHub ${ago(w.savedAt)}` : '');
}
setInterval(savedLabel, 30000);

function fitTitle() {
  const t = $('titleInput');
  t.style.height = 'auto';
  t.style.height = `${t.scrollHeight}px`;
}

function markDirty() {
  w.dirty = true;
  $('publishedNotice').hidden = true;
  setSaveState('Unsaved changes');
  clearTimeout(w.timer);
  w.timer = setTimeout(writeAutosave, 2000);
}

function writeAutosave() {
  clearTimeout(w.timer);
  if (!w.ed || !w.dirty) return;
  store.set(AUTOSAVE(w.slug), JSON.stringify({
    title: $('titleInput').value,
    markdown: w.ed.getLocalMarkdown(),
    meta: w.meta,
    savedAt: new Date().toISOString(),
    // The GitHub version this text started from, so a restore can't overwrite newer work.
    base: { mdSha: w.mdSha, updated: w.entry ? w.entry.updated : null },
  }));
  setSaveState('Saved on this device');
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') writeAutosave(); });
window.addEventListener('beforeunload', (e) => {
  if (w.ed && w.dirty) { writeAutosave(); e.preventDefault(); e.returnValue = ''; }
});

function readAutosave(slug) {
  try { return JSON.parse(store.get(AUTOSAVE(slug)) || 'null'); } catch { return null; }
}

function closeEditor() {
  clearTimeout(w.timer);
  if (w.ed) w.ed.destroy();
  w.ed = null;
  w.dirty = false;
  document.body.classList.remove('writing');
}

async function openWriter({ slug = null, entry = null, markdown = '', mdSha = null }) {
  closeEditor();
  Object.assign(w, {
    slug, entry, mdSha, status: entry ? entry.status : 'new', dirty: false, savedAt: null, busy: false,
    meta: entry ? { slug: entry.slug, date: entry.date, tags: [...(entry.tags || [])], summary: entry.summary || '' }
      : { slug: '', date: '', tags: [], summary: '' },
  });
  showScreen('write');
  document.body.classList.add('writing');
  $('publishedNotice').hidden = true;
  $('titleInput').value = entry ? entry.title : '';
  fitTitle();
  setSaveState('');
  refreshBar();
  $('editorBody').innerHTML = '<p class="loading">Loading the editor…</p>';

  const { createEditor } = await loadEditorModule();
  $('editorBody').textContent = '';
  w.ed = await createEditor({
    element: $('editorBody'),
    toolbar: $('editorToolbar'),
    markdown,
    readImage: (path) => api().readBlob(path),
    onChange: markDirty,
  });

  // Offer a newer local copy.
  const local = readAutosave(slug);
  if (local && (!entry || local.savedAt > entry.updated)) {
    const hasNewImages = /\]\(blob:/.test(local.markdown);
    const base = local.base || {};
    const changedSince = base.mdSha !== mdSha || base.updated !== (entry ? entry.updated : null);
    const restore = await confirmBox({
      title: 'Restore your unsaved changes?',
      text: `This device has changes from ${ago(local.savedAt)} that were not saved to GitHub.` +
        (changedSince ? ' The post was also changed elsewhere since then, so saving will ask you to reload or copy your text.' : '') +
        (hasNewImages ? ' Images added since your last save need to be added again.' : ''),
      ok: 'Restore',
      cancel: 'Discard',
    });
    if (restore) {
      $('titleInput').value = local.title;
      fitTitle();
      w.meta = { ...w.meta, ...local.meta, slug: w.status === 'published' ? w.meta.slug : local.meta.slug };
      await w.ed.setMarkdown(w.ed.dropBlobImages(local.markdown));
      if (changedSince) {
        // Save against the version this text came from: the conflict check then stops the overwrite.
        w.mdSha = base.mdSha === undefined ? 'unknown' : base.mdSha;
        if (w.entry) w.entry = { ...w.entry, updated: base.updated === undefined ? 'unknown' : base.updated };
      }
      markDirty();
    } else {
      store.del(AUTOSAVE(slug));
    }
  }
  if (!entry) $('titleInput').focus();
}

openPost = async (slug) => {
  try {
    const entry = state.index.posts.find((p) => p.slug === slug);
    const md = await api().readText(`posts/${slug}.md`);
    await openWriter({ slug, entry, markdown: md ? md.text : '', mdSha: md ? md.sha : null });
  } catch (e) {
    handleError(e);
  }
};
newPost = () => openWriter({});

async function leaveWriter() {
  if (w.dirty) {
    writeAutosave();
    const ok = await confirmBox({
      title: 'Leave without saving?',
      text: 'Your changes are kept on this device, but they are not saved to GitHub yet.',
      ok: 'Leave',
      cancel: 'Stay',
    });
    if (!ok) return;
  }
  closeEditor();
  showList();
}
$('backBtn').addEventListener('click', leaveWriter);

$('titleInput').addEventListener('input', () => { fitTitle(); markDirty(); });
$('titleInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); w.ed && w.ed.focus(); }
});
document.addEventListener('editor:toast', (e) => toast(e.detail));

document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's' || !w.ed || $('previewBtn').closest('[hidden]')) return;
  e.preventDefault();
  if (w.status === 'published') toast('Press Update to publish changes');
  else savePost('draft');
});

/* ---------- saving ---------- */
async function savePost(mode) {
  if (w.busy || !w.ed) return;
  const title = $('titleInput').value.trim();
  if (!title) {
    toast('Add a title first.');
    $('titleInput').focus();
    return;
  }
  writeAutosave(); // keeps the text if the save fails or the token expired
  w.busy = true;
  refreshBar();
  setSaveState('Saving…');
  try {
    // Built from fresh copies of the shared files; runs again if main moves while saving.
    let built;
    const result = await api().commit(async () => {
      const fresh = await readShared();
      const current = w.slug ? fresh.index.posts.find((p) => p.slug === w.slug) : null;
      // The post itself changed elsewhere (or was deleted): stop.
      if (w.slug && w.entry && (!current || current.updated !== w.entry.updated)) throw new GitHubError('conflict');

      const others = fresh.index.posts.map((p) => p.slug).filter((s) => s !== w.slug);
      const slug = w.meta.slug || uniqueSlug(slugify(title), others, today());
      if (others.includes(slug)) throw new GitHubError('slug-taken');

      const { markdown, images } = w.ed.getMarkdown(slug);
      const uploads = await w.ed.encodeImages(images);
      const status = mode === 'publish' ? 'published' : (w.status === 'published' ? 'published' : 'draft');
      const entry = {
        slug,
        title,
        date: w.meta.date || (status === 'published' ? today() : ''),
        tags: w.meta.tags,
        summary: w.meta.summary,
        status,
        minutes: readingMinutes(markdown),
        updated: new Date().toISOString(),
      };
      const renamed = w.slug && w.slug !== slug; // a draft whose link changed before its first publish
      const mdPath = `posts/${slug}.md`;
      let index = renamed ? removePost(fresh.index, w.slug) : fresh.index;
      index = upsertPost(index, entry);

      const changes = [
        { path: mdPath, text: markdown },
        { path: INDEX, text: stringifyIndex(index) },
        ...uploads,
      ];
      const expect = { [mdPath]: renamed || !w.slug ? null : w.mdSha, [INDEX]: fresh.indexSha };
      if (renamed) {
        changes.push({ path: `posts/${w.slug}.md`, delete: true });
        expect[`posts/${w.slug}.md`] = w.mdSha;
      }
      if (status === 'published') {
        changes.push({ path: SITEMAP, text: sitemapAdd(fresh.sitemap, postUrl(slug)) });
        expect[SITEMAP] = fresh.sitemapSha;
      }
      built = { slug, entry, status, mdPath, index, images };
      return { message: status === 'published' ? `Publish: ${title}` : `Draft: ${title} [skip ci]`, changes, expect };
    });

    // Saved: remember the new state straight from the commit (no extra request that could fail).
    const { slug, entry, status, mdPath, index, images } = built;
    store.del(AUTOSAVE(w.slug));
    store.del(AUTOSAVE(slug));
    w.ed.markImagesSaved(images);
    Object.assign(w, { slug, entry, mdSha: result.blobs[mdPath], status, dirty: false, savedAt: entry.updated });
    w.meta = { ...w.meta, slug, date: entry.date };
    state.index = index;
    if (mode === 'publish') {
      $('publishedText').textContent = `Published. It'll be live at /post.html?slug=${slug} in about a minute.`;
      $('publishedView').href = postUrl(slug);
      $('publishedNotice').hidden = false;
    }
    toast(mode === 'publish' ? 'Published.' : 'Draft saved.');
  } catch (e) {
    if (e instanceof GitHubError && e.code === 'conflict') {
      showConflict();
    } else if (e instanceof GitHubError && e.code === 'slug-taken') {
      toast('That link is already used by another post. Change it in ⚙.');
    } else {
      handleError(e);
    }
  } finally {
    w.busy = false;
    if (w.ed) {
      refreshBar();
      if (w.dirty) setSaveState('Saved on this device');
      else savedLabel();
    }
  }
}
$('saveDraftBtn').addEventListener('click', () => savePost('draft'));

async function showConflict() {
  const choice = await showDialog($('conflictDialog'));
  if (choice === 'copy') {
    const text = `# ${$('titleInput').value}\n\n${w.ed.getLocalMarkdown()}`;
    try { await navigator.clipboard.writeText(text); toast('Your text is copied.'); } catch { toast('Copy failed.'); }
  } else if (choice === 'reload') {
    if (!w.slug) return; // a new post has nothing on GitHub to reload: keep the text
    store.del(AUTOSAVE(w.slug));
    w.dirty = false;
    await loadIndex().catch(handleError);
    if (w.slug && state.index.posts.some((p) => p.slug === w.slug)) openPost(w.slug);
    else { closeEditor(); showList(); }
  }
}

/* ---------- publish box (Publish… / Update / ⚙) ---------- */
let boxTags = [];
let boxMode = 'settings';

function renderTagChips() {
  const ul = $('tagChips');
  ul.textContent = '';
  boxTags.forEach((t, i) => {
    const li = el('li', 'chip chip-x', t);
    const x = el('button', '', '×');
    x.type = 'button';
    x.setAttribute('aria-label', `Remove ${t}`);
    x.addEventListener('click', () => { boxTags.splice(i, 1); renderTagChips(); });
    li.append(x);
    ul.append(li);
  });
}

function addTag(value) {
  const t = value.trim().replace(/,$/, '');
  if (t && !boxTags.some((x) => x.toLowerCase() === t.toLowerCase())) boxTags.push(t);
  renderTagChips();
}

$('tagInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault();
    addTag(e.target.value);
    e.target.value = '';
  } else if (e.key === 'Backspace' && !e.target.value && boxTags.length) {
    boxTags.pop();
    renderTagChips();
  }
});
$('summaryInput').addEventListener('input', (e) => { $('summaryCount').textContent = `${e.target.value.length} / 160`; });

function openPublishBox(mode) {
  if (!w.ed) return;
  boxMode = mode;
  const published = w.status === 'published';
  const title = $('titleInput').value.trim();
  const others = state.index.posts.map((p) => p.slug).filter((s) => s !== w.slug);

  $('publishTitle').textContent = mode === 'settings' ? 'Post settings' : (published ? 'Update post' : 'Publish');
  $('publishOk').textContent = mode === 'settings' ? 'Save' : (published ? 'Update now' : 'Publish now');
  $('summaryInput').value = w.meta.summary;
  $('summaryCount').textContent = `${w.meta.summary.length} / 160`;
  boxTags = [...w.meta.tags];
  renderTagChips();
  $('tagInput').value = '';

  // Suggest existing tags, most used first.
  const counts = new Map();
  state.index.posts.forEach((p) => (p.tags || []).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
  $('tagSuggestions').textContent = '';
  [...counts.entries()].sort((a, b) => b[1] - a[1]).forEach(([t]) => $('tagSuggestions').append(Object.assign(document.createElement('option'), { value: t })));

  $('slugInput').value = w.meta.slug || uniqueSlug(slugify(title), others, today());
  $('slugInput').readOnly = published;
  $('slugHint').textContent = published ? 'The link is fixed once a post is published, so shared links keep working.'
    : `dev-mahmoudhamed.github.io/post.html?slug=${$('slugInput').value}`;
  $('dateInput').value = w.meta.date || (mode === 'publish' ? today() : '');
  $('publishError').hidden = true;

  const warn = [!w.meta.summary && 'summary', !w.meta.tags.length && 'tags'].filter(Boolean);
  $('publishWarn').textContent = warn.length ? `No ${warn.join(' or ')} yet. The post works without, but lists look better with them.` : '';
  $('publishWarn').hidden = !warn.length || mode === 'settings';

  $('publishDialog').returnValue = '';
  $('publishDialog').showModal();
}

$('slugInput').addEventListener('input', (e) => {
  if (!e.target.readOnly) $('slugHint').textContent = `dev-mahmoudhamed.github.io/post.html?slug=${e.target.value}`;
});

$('publishForm').addEventListener('submit', (e) => {
  if (e.submitter && e.submitter.value !== 'ok') return;
  if ($('tagInput').value.trim()) { addTag($('tagInput').value); $('tagInput').value = ''; }
  const slug = $('slugInput').value.trim();
  const others = state.index.posts.map((p) => p.slug).filter((s) => s !== w.slug);
  const error = !$('titleInput').value.trim() ? 'Add a title first.'
    : !/^[a-z0-9-]+$/.test(slug) ? 'The link can only use small letters, numbers and dashes.'
    : others.includes(slug) ? 'Another post already uses this link.'
    : '';
  if (error) {
    e.preventDefault();
    $('publishError').textContent = error;
    $('publishError').hidden = false;
    return;
  }
  const changed = slug !== w.meta.slug || $('summaryInput').value.trim() !== w.meta.summary
    || $('dateInput').value !== w.meta.date || boxTags.join('\n') !== w.meta.tags.join('\n');
  w.meta = { slug, date: $('dateInput').value, tags: [...boxTags], summary: $('summaryInput').value.trim() };
  if (boxMode === 'publish') setTimeout(() => savePost('publish'));
  else if (changed) markDirty();
});

$('publishBtn').addEventListener('click', () => openPublishBox('publish'));
$('settingsBtn').addEventListener('click', () => openPublishBox('settings'));

/* ---------- preview ---------- */
async function openPreview() {
  if (!w.ed) return;
  const { renderPostHtml } = await import('./render.js');
  const md = w.ed.getPreviewMarkdown();
  $('pvTitle').textContent = $('titleInput').value.trim() || 'Untitled';
  const date = w.meta.date || today();
  $('pvDate').textContent = new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric' });
  $('pvRead').textContent = `${readingMinutes(md)} min read`;
  $('pvTags').textContent = '';
  w.meta.tags.forEach((t) => $('pvTags').append(el('li', 'chip', t)));
  $('pvSummary').querySelector('p').textContent = w.meta.summary;
  $('pvSummary').hidden = !w.meta.summary;
  $('pvBody').innerHTML = renderPostHtml(md, { allowBlobImages: true });
  $('preview').hidden = false;
  document.body.classList.add('previewing');
  $('previewClose').focus();
}
function closePreview() {
  $('preview').hidden = true;
  document.body.classList.remove('previewing');
  $('previewBtn').focus();
}
$('previewBtn').addEventListener('click', openPreview);
$('previewClose').addEventListener('click', closePreview);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('preview').hidden) closePreview(); });

/* ------------------------------------------------------------------
   Start
   ------------------------------------------------------------------ */
const saved = store.get(TOKEN_KEY);
if (saved) {
  signIn(saved).catch((e) => {
    if (e.code === 'network') {
      // Keep the saved token; pressing Sign in tries again.
      signinNote(SIGNIN_MESSAGES.network);
      $('tokenInput').value = saved;
      showScreen('signin');
    } else {
      signOut(e.code === 'bad-token' ? EXPIRED : (SIGNIN_MESSAGES[e.code] || e.message));
    }
  });
} else {
  showScreen('signin');
}
