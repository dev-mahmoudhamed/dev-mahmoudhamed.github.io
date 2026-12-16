// In-memory fake of the GitHub REST endpoints assets/js/github.js uses.
// Tests import startFakeGitHub(); `node tests/fake-github.mjs` runs it on 127.0.0.1:8787,
// seeded from this working copy, for trying the admin page without the real repo.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, relative, sep } from 'node:path';

const OWNER = 'dev-mahmoudhamed';
const REPO = 'dev-mahmoudhamed.github.io';
const BRANCH = 'main';

const gitSha = (kind, buf) => createHash('sha1').update(`${kind} ${buf.length}\0`).update(buf).digest('hex');

export async function startFakeGitHub({ files = {}, token = 'test-token', login = OWNER, push = true, port = 0 } = {}) {
  const blobs = new Map();   // sha -> Buffer
  const trees = new Map();   // sha -> Map(path -> blob sha)
  const commits = new Map(); // sha -> { tree, parent, message, paths }
  const log = [];            // commits made after the seed
  let head = null;
  let revoked = false;

  const putBlob = (buf) => { const sha = gitSha('blob', buf); blobs.set(sha, buf); return sha; };
  const putTree = (map) => {
    const sha = gitSha('tree', Buffer.from(JSON.stringify([...map].sort())));
    trees.set(sha, map);
    return sha;
  };
  const changedPaths = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((p) => a.get(p) !== b.get(p));
  const putCommit = (treeSha, parent, message) => {
    const sha = gitSha('commit', Buffer.from(`${treeSha}${parent}${message}${commits.size}`));
    const parentTree = parent ? trees.get(commits.get(parent).tree) : new Map();
    commits.set(sha, { tree: treeSha, parent, message, paths: changedPaths(parentTree, trees.get(treeSha)) });
    return sha;
  };
  const headTree = () => trees.get(commits.get(head).tree);

  const seedTree = new Map();
  for (const [path, content] of Object.entries(files)) seedTree.set(path, putBlob(Buffer.from(content)));
  head = putCommit(putTree(seedTree), null, 'seed');

  const editFile = (path, text) => {
    const map = new Map(headTree());
    map.set(path, putBlob(Buffer.from(text)));
    head = putCommit(putTree(map), head, `Edit elsewhere: ${path}`);
    log.push(commits.get(head));
  };

  const send = (res, status, body, type = 'application/json') => {
    res.writeHead(status, {
      'Content-Type': type,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Accept, Content-Type, X-GitHub-Api-Version',
    });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  };

  const readBody = (req) => new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => resolve(data ? JSON.parse(data) : {}));
  });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const path = decodeURIComponent(url.pathname);
    if (req.method === 'OPTIONS') return send(res, 204, '', 'text/plain');

    // Test hooks, for the browser checks
    if (req.method === 'POST' && path === '/__edit') { const b = await readBody(req); editFile(b.path, b.text); return send(res, 200, { ok: true }); }
    if (req.method === 'POST' && path === '/__revoke') { revoked = true; return send(res, 200, { ok: true }); }
    if (req.method === 'GET' && path === '/__log') return send(res, 200, log.map(({ message, paths }) => ({ message, paths })));

    const auth = (req.headers.authorization || '').replace(/^(Bearer|token)\s+/i, '');
    if (revoked || auth !== token) return send(res, 401, { message: 'Bad credentials' });

    if (req.method === 'GET' && path === '/user') return send(res, 200, { login });
    const base = `/repos/${OWNER}/${REPO}`;
    if (!path.startsWith(base)) return send(res, 404, { message: 'Not Found' });
    const rest = path.slice(base.length);

    if (req.method === 'GET' && rest === '') return send(res, 200, { full_name: `${OWNER}/${REPO}`, permissions: { push } });

    if (req.method === 'GET' && rest.startsWith('/contents/')) {
      const file = rest.slice('/contents/'.length);
      const ref = url.searchParams.get('ref') || BRANCH;
      const commit = commits.get(ref === BRANCH ? head : ref);
      if (!commit) return send(res, 404, { message: 'No commit found for the ref' });
      const tree = trees.get(commit.tree);
      if (tree.has(file)) {
        const buf = blobs.get(tree.get(file));
        if ((req.headers.accept || '').includes('raw')) return send(res, 200, buf, 'application/octet-stream');
        return send(res, 200, { type: 'file', path: file, sha: tree.get(file), encoding: 'base64', content: buf.toString('base64').replace(/(.{60})/g, '$1\n') });
      }
      const children = [...tree].filter(([p]) => p.startsWith(`${file}/`) && !p.slice(file.length + 1).includes('/'));
      if (!children.length) return send(res, 404, { message: 'Not Found' });
      return send(res, 200, children.map(([p, sha]) => ({ type: 'file', path: p, name: p.split('/').pop(), sha })));
    }

    if (req.method === 'GET' && rest === `/git/ref/heads/${BRANCH}`) return send(res, 200, { ref: `refs/heads/${BRANCH}`, object: { sha: head, type: 'commit' } });

    const commitMatch = rest.match(/^\/git\/commits\/([0-9a-f]{40})$/);
    if (req.method === 'GET' && commitMatch) {
      const c = commits.get(commitMatch[1]);
      return c ? send(res, 200, { sha: commitMatch[1], tree: { sha: c.tree } }) : send(res, 404, { message: 'Not Found' });
    }

    const treeMatch = rest.match(/^\/git\/trees\/([0-9a-f]{40})$/);
    if (req.method === 'GET' && treeMatch) {
      const t = trees.get(treeMatch[1]);
      if (!t) return send(res, 404, { message: 'Not Found' });
      return send(res, 200, { sha: treeMatch[1], truncated: false, tree: [...t].map(([p, sha]) => ({ path: p, type: 'blob', mode: '100644', sha })) });
    }

    if (req.method === 'POST' && rest === '/git/blobs') {
      const b = await readBody(req);
      return send(res, 201, { sha: putBlob(Buffer.from(b.content, b.encoding === 'base64' ? 'base64' : 'utf8')) });
    }

    if (req.method === 'POST' && rest === '/git/trees') {
      const b = await readBody(req);
      const map = new Map(trees.get(b.base_tree) || []);
      for (const e of b.tree) {
        if (e.sha === null) {
          if (!map.has(e.path)) return send(res, 422, { message: `path ${e.path} not in tree` });
          map.delete(e.path);
        } else map.set(e.path, e.sha);
      }
      return send(res, 201, { sha: putTree(map) });
    }

    if (req.method === 'POST' && rest === '/git/commits') {
      const b = await readBody(req);
      return send(res, 201, { sha: putCommit(b.tree, b.parents[0], b.message) });
    }

    if (req.method === 'PATCH' && rest === `/git/refs/heads/${BRANCH}`) {
      const b = await readBody(req);
      const c = commits.get(b.sha);
      if (!c || (!b.force && c.parent !== head)) return send(res, 422, { message: 'Update is not a fast forward' });
      head = b.sha;
      log.push(c);
      return send(res, 200, { object: { sha: head } });
    }

    return send(res, 404, { message: 'Not Found' });
  });

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
    files: () => Object.fromEntries([...headTree()].map(([p, sha]) => [p, blobs.get(sha).toString('utf8')])),
    commits: () => log.map(({ message, paths }) => ({ message, paths: [...paths] })),
    editFile,
    revoke: () => { revoked = true; },
  };
}

// CLI: seed from this working copy and listen on 8787.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files = {};
  const walk = (dir) => readdirSync(dir).forEach((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else files[relative(root, full).split(sep).join('/')] = readFileSync(full);
  });
  walk(join(root, 'posts'));
  for (const f of ['sitemap.xml', 'assets/og.png']) files[f] = readFileSync(join(root, f));
  const gh = await startFakeGitHub({ files, port: 8787 });
  console.log(`Fake GitHub on ${gh.url} (token: test-token). POST /__edit {path,text} or /__revoke, GET /__log to test.`);
}
