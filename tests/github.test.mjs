import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startFakeGitHub } from './fake-github.mjs';
import { createRepo, GitHubError } from '../assets/js/github.js';

const seed = {
  'posts/index.json': '{"posts":[]}\n',
  'posts/hello.md': 'مرحبا — hello\n',
  'sitemap.xml': '<urlset>\n</urlset>\n',
  'posts/images/hello/1-a.webp': 'img-a',
  'posts/images/hello/2-b.gif': 'img-b',
};

async function withFake(opts, fn) {
  const gh = await startFakeGitHub({ files: seed, ...opts });
  try { await fn(gh); } finally { await gh.close(); }
}

const client = (gh, token = 'test-token') => createRepo({ token, apiBase: gh.url });

const rejectsWith = (promise, code) =>
  assert.rejects(promise, (e) => e instanceof GitHubError && e.code === code);

test('checkAccess returns login', () => withFake({}, async (gh) => {
  assert.deepEqual(await client(gh).checkAccess(), { login: 'dev-mahmoudhamed' });
}));

test('wrong token maps to bad-token', () => withFake({}, async (gh) => {
  await rejectsWith(client(gh, 'wrong').checkAccess(), 'bad-token');
}));

test('other user maps to wrong-user', () => withFake({ login: 'someone-else' }, async (gh) => {
  await rejectsWith(client(gh).checkAccess(), 'wrong-user');
}));

test('push false maps to no-push', () => withFake({ push: false }, async (gh) => {
  await rejectsWith(client(gh).checkAccess(), 'no-push');
}));

test('unreachable server maps to network', async () => {
  const repo = createRepo({ token: 't', apiBase: 'http://127.0.0.1:9' });
  await rejectsWith(repo.checkAccess(), 'network');
});

test('readText decodes UTF-8 (Arabic text round-trips)', () => withFake({}, async (gh) => {
  const file = await client(gh).readText('posts/hello.md');
  assert.equal(file.text, 'مرحبا — hello\n');
  assert.match(file.sha, /^[0-9a-f]{40}$/);
}));

test('readText returns null for a missing file', () => withFake({}, async (gh) => {
  assert.equal(await client(gh).readText('posts/nope.md'), null);
}));

test('readBlob returns the raw bytes', () => withFake({}, async (gh) => {
  const blob = await client(gh).readBlob('posts/images/hello/1-a.webp');
  assert.equal(await blob.text(), 'img-a');
}));

test('listDir lists image files', () => withFake({}, async (gh) => {
  assert.deepEqual((await client(gh).listDir('posts/images/hello')).sort(),
    ['posts/images/hello/1-a.webp', 'posts/images/hello/2-b.gif']);
  assert.deepEqual(await client(gh).listDir('posts/images/none'), []);
}));

test('commit writes two files in one commit', () => withFake({}, async (gh) => {
  const repo = client(gh);
  const index = await repo.readText('posts/index.json');
  const before = gh.commits().length;
  await repo.commit({
    message: 'Draft: New [skip ci]',
    changes: [
      { path: 'posts/new.md', text: 'شكرا\n' },
      { path: 'posts/index.json', text: '{"posts":[1]}\n' },
      { path: 'posts/images/new/1-x.webp', base64: btoa('bin') },
    ],
    expect: { 'posts/new.md': null, 'posts/index.json': index.sha },
  });
  const commits = gh.commits();
  assert.equal(commits.length, before + 1);
  assert.equal(commits.at(-1).message, 'Draft: New [skip ci]');
  assert.deepEqual(commits.at(-1).paths.sort(), ['posts/images/new/1-x.webp', 'posts/index.json', 'posts/new.md']);
  assert.equal(gh.files()['posts/new.md'], 'شكرا\n');
  assert.equal(gh.files()['posts/images/new/1-x.webp'], 'bin');
}));

test('commit deletes files', () => withFake({}, async (gh) => {
  const repo = client(gh);
  const md = await repo.readText('posts/hello.md');
  await repo.commit({
    message: 'Delete: Hello',
    changes: [{ path: 'posts/hello.md', delete: true }, { path: 'posts/images/hello/1-a.webp', delete: true }],
    expect: { 'posts/hello.md': md.sha },
  });
  assert.equal(gh.files()['posts/hello.md'], undefined);
  assert.equal(gh.files()['posts/images/hello/1-a.webp'], undefined);
  assert.equal(gh.files()['posts/images/hello/2-b.gif'], 'img-b');
}));

test('commit rejects when an expected sha changed', () => withFake({}, async (gh) => {
  const repo = client(gh);
  const md = await repo.readText('posts/hello.md');
  gh.editFile('posts/hello.md', 'edited elsewhere\n');
  const before = gh.commits().length;
  await rejectsWith(repo.commit({
    message: 'Publish: Hello',
    changes: [{ path: 'posts/hello.md', text: 'mine\n' }],
    expect: { 'posts/hello.md': md.sha },
  }), 'conflict');
  assert.equal(gh.files()['posts/hello.md'], 'edited elsewhere\n');
  assert.equal(gh.commits().length, before);
}));

test('commit with expect null rejects if the file exists', () => withFake({}, async (gh) => {
  await rejectsWith(client(gh).commit({
    message: 'Draft: Hello [skip ci]',
    changes: [{ path: 'posts/hello.md', text: 'x\n' }],
    expect: { 'posts/hello.md': null },
  }), 'conflict');
}));

test('401 maps to bad-token after revoke', () => withFake({}, async (gh) => {
  const repo = client(gh);
  await repo.checkAccess();
  gh.revoke();
  await rejectsWith(repo.readText('posts/hello.md'), 'bad-token');
}));

test('commit retries once when the branch moved during save', () => withFake({}, async (gh) => {
  let patches = 0;
  const fetchImpl = (url, init) => {
    if (init.method === 'PATCH' && patches++ === 0) gh.editFile('other.txt', 'pushed in between\n');
    return fetch(url, init);
  };
  const repo = createRepo({ token: 'test-token', apiBase: gh.url, fetchImpl });
  await repo.commit({ message: 'Publish: New', changes: [{ path: 'posts/new.md', text: 'x\n' }], expect: { 'posts/new.md': null } });
  assert.equal(patches, 2);
  assert.equal(gh.files()['posts/new.md'], 'x\n');
  assert.equal(gh.files()['other.txt'], 'pushed in between\n');
}));

test('commit returns the blob sha of each written file', () => withFake({}, async (gh) => {
  const repo = client(gh);
  const result = await repo.commit({ message: 'Draft: N [skip ci]', changes: [{ path: 'posts/new.md', text: 'n\n' }], expect: { 'posts/new.md': null } });
  assert.equal(result.blobs['posts/new.md'], (await repo.readText('posts/new.md')).sha);
}));

test('commit rebuilds the changes when main moved during save', () => withFake({}, async (gh) => {
  let patches = 0;
  const fetchImpl = (url, init) => {
    if (init.method === 'PATCH' && patches++ === 0) gh.editFile('posts/index.json', '{"posts":["other"]}\n');
    return fetch(url, init);
  };
  const repo = createRepo({ token: 'test-token', apiBase: gh.url, fetchImpl });
  let builds = 0;
  await repo.commit(async () => {
    builds++;
    const index = await repo.readText('posts/index.json');
    const posts = JSON.parse(index.text).posts.concat('mine');
    return { message: 'Publish: Mine', changes: [{ path: 'posts/index.json', text: JSON.stringify({ posts }) + '\n' }], expect: { 'posts/index.json': index.sha } };
  });
  assert.equal(builds, 2);
  assert.deepEqual(JSON.parse(gh.files()['posts/index.json']).posts, ['other', 'mine']);
}));

test('commit does not retry a 422 that is not the ref update', () => withFake({}, async (gh) => {
  let trees = 0;
  const fetchImpl = (url, init) => {
    if (init.method === 'POST' && url.endsWith('/git/trees')) { trees++; return Promise.resolve(new Response('{"message":"bad tree"}', { status: 422 })); }
    return fetch(url, init);
  };
  const repo = createRepo({ token: 'test-token', apiBase: gh.url, fetchImpl });
  await rejectsWith(repo.commit({ message: 'x', changes: [{ path: 'a.md', text: 'a' }], expect: {} }), 'http');
  assert.equal(trees, 1);
}));
