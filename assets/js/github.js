// GitHub API client for the admin page: access check, reading files, one-commit writes.

export class GitHubError extends Error {
  /** @param {'bad-token'|'wrong-user'|'no-push'|'conflict'|'not-found'|'network'|'http'} code */
  constructor(code, message, status) {
    super(message || code);
    this.code = code;
    this.status = status;
  }
}

export function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const textToBase64 = (text) => bytesToBase64(new TextEncoder().encode(text));
const base64ToText = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

export function createRepo({
  token,
  apiBase = 'https://api.github.com',
  owner = 'dev-mahmoudhamed',
  repo = 'dev-mahmoudhamed.github.io',
  branch = 'main',
  fetchImpl = globalThis.fetch.bind(globalThis),
}) {
  const repoPath = `/repos/${owner}/${repo}`;
  const filePath = (path) => path.split('/').map(encodeURIComponent).join('/');

  async function call(method, path, { body, accept = 'application/vnd.github+json', allow404 = false } = {}) {
    let res;
    try {
      res = await fetchImpl(apiBase + path, {
        method,
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: accept,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new GitHubError('network', e.message);
    }
    if (res.status === 401) throw new GitHubError('bad-token', 'Bad credentials', 401);
    if (res.status === 404 && allow404) return null;
    if (res.status === 404) throw new GitHubError('not-found', path, 404);
    if (!res.ok) {
      const msg = await res.json().then((j) => j.message, () => res.statusText);
      throw new GitHubError('http', msg, res.status);
    }
    return res;
  }

  const json = async (...args) => {
    const res = await call(...args);
    return res && res.json();
  };

  async function checkAccess() {
    const user = await json('GET', '/user');
    if (user.login.toLowerCase() !== owner.toLowerCase()) throw new GitHubError('wrong-user', user.login);
    const info = await json('GET', repoPath);
    if (!info.permissions || !info.permissions.push) throw new GitHubError('no-push');
    return { login: user.login };
  }

  async function readText(path) {
    const file = await json('GET', `${repoPath}/contents/${filePath(path)}?ref=${branch}`, { allow404: true });
    if (!file) return null;
    return { text: base64ToText(file.content), sha: file.sha };
  }

  async function readBlob(path) {
    const res = await call('GET', `${repoPath}/contents/${filePath(path)}?ref=${branch}`, { accept: 'application/vnd.github.raw+json', allow404: true });
    return res && res.blob();
  }

  async function listDir(path) {
    const list = await json('GET', `${repoPath}/contents/${filePath(path)}?ref=${branch}`, { allow404: true });
    return Array.isArray(list) ? list.filter((e) => e.type === 'file').map((e) => e.path) : [];
  }

  // One attempt: check expected shas against the head, then blobs -> tree -> commit -> ref.
  async function commitOnce({ message, changes, expect }) {
    const ref = await json('GET', `${repoPath}/git/ref/heads/${branch}`);
    const headSha = ref.object.sha;
    const headCommit = await json('GET', `${repoPath}/git/commits/${headSha}`);
    const headTree = await json('GET', `${repoPath}/git/trees/${headCommit.tree.sha}?recursive=1`);
    const shaAt = new Map(headTree.tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));

    for (const [path, sha] of Object.entries(expect || {})) {
      if ((shaAt.get(path) ?? null) !== sha) throw new GitHubError('conflict', `${path} changed elsewhere`);
    }

    const tree = [];
    const blobs = {};
    for (const c of changes) {
      if (c.delete) {
        if (shaAt.has(c.path)) tree.push({ path: c.path, mode: '100644', type: 'blob', sha: null });
        continue;
      }
      const blob = await json('POST', `${repoPath}/git/blobs`, {
        body: { content: c.base64 ?? textToBase64(c.text), encoding: 'base64' },
      });
      tree.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.sha });
      blobs[c.path] = blob.sha;
    }

    const newTree = await json('POST', `${repoPath}/git/trees`, { body: { base_tree: headCommit.tree.sha, tree } });
    const commit = await json('POST', `${repoPath}/git/commits`, { body: { message, tree: newTree.sha, parents: [headSha] } });
    try {
      await call('PATCH', `${repoPath}/git/refs/heads/${branch}`, { body: { sha: commit.sha, force: false } });
    } catch (e) {
      if (e instanceof GitHubError && e.status === 422) e.moved = true; // main moved since we read it
      throw e;
    }
    return { sha: commit.sha, blobs };
  }

  // `args` is { message, changes, expect }, or a function that builds them from fresh reads.
  // If main moves between reading and updating the ref, the whole thing runs once more,
  // rebuilt from the new state when `args` is a function.
  async function commit(args) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await commitOnce(typeof args === 'function' ? await args() : args);
      } catch (e) {
        if (!e.moved) throw e;
        if (attempt === 1) throw new GitHubError('conflict', 'The site changed while saving');
      }
    }
  }

  return { checkAccess, readText, readBlob, listDir, commit };
}
