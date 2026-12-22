const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');

const handlers = new Map();
const electron = {
  app: {
    isPackaged: false,
    getPath: key => path.join(globalThis.__cratevaultVerifyRoot, key),
    getAppPath: () => globalThis.__cratevaultVerifyRoot,
    whenReady: () => new Promise(() => {}),
    on() {}
  },
  BrowserWindow: class {},
  dialog: {},
  ipcMain: { handle: (name, callback) => handlers.set(name, callback) },
  shell: {}
};
const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  return request === 'electron' ? electron : originalLoad.call(this, request, parent, isMain);
};
require('../electron/main.cjs');
Module._load = originalLoad;

const checksum = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function createFixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cratevault-registry-verify-'));
  t.after(async () => fs.rm(root, { recursive: true, force: true }));
  globalThis.__cratevaultVerifyRoot = root;
  process.env.CRATEVAULT_REPO_ROOT = root;
  const archive = Buffer.from('published registry test crate');
  const archivePath = path.join(root, 'crates', 'adler2', '2.0.1.crate');
  await fs.mkdir(path.dirname(archivePath), { recursive: true });
  await fs.writeFile(archivePath, archive);
  const record = { name: 'adler2', vers: '2.0.1', deps: [], cksum: checksum(archive), features: {}, yanked: false };
  const base = 'https://raw.githubusercontent.com/Ulyanique/CratesVault/main';
  return { root, archive, record, base };
}

function verifyEvent() {
  const progress = [];
  return { progress, event: { sender: { id: 77, isDestroyed: () => false, send: (_channel, value) => progress.push(value) } } };
}

function mockRegistryFetch(fixture, { archiveBytes = fixture.archive, record = fixture.record, requests = [] } = {}) {
  global.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), method: options.method || 'GET' });
    if (String(url) === `${fixture.base}/index/config.json`) {
      return Response.json({ dl: `${fixture.base}/crates/{crate}/{version}.crate` });
    }
    if (String(url) === `${fixture.base}/index/ad/le/adler2`) return new Response(JSON.stringify(record));
    if (String(url) === `${fixture.base}/crates/adler2/2.0.1.crate` && options.method === 'HEAD') return new Response(null, { status: 200 });
    if (String(url) === `${fixture.base}/crates/adler2/2.0.1.crate` && options.method !== 'HEAD') return new Response(archiveBytes, { status: 200 });
    return new Response('unexpected request', { status: 404 });
  };
  return requests;
}

test('verifies published config, sparse record checksum, and crate URL', async t => {
  const fixture = await createFixture(t);
  const requests = mockRegistryFetch(fixture);
  const { event, progress } = verifyEvent();

  const result = await handlers.get('cratevault:verify-published-registry')(event);

  assert.equal(result.checked, 1);
  assert.equal(result.total, 1);
  assert.deepEqual(result.errors, []);
  assert.ok(requests.some(request => request.method === 'HEAD' && request.url.endsWith('/crates/adler2/2.0.1.crate')));
  assert.ok(progress.some(item => item.stage === 'verified' && item.version === '2.0.1'));
});

test('deep verification hashes the complete published archive stream', async t => {
  const fixture = await createFixture(t);
  const requests = mockRegistryFetch(fixture);
  const { event, progress } = verifyEvent();

  const result = await handlers.get('cratevault:verify-published-registry')(event, { deep: true });

  assert.equal(result.checked, 1);
  assert.deepEqual(result.errors, []);
  assert.ok(requests.some(request => request.method === 'GET' && request.url.endsWith('/crates/adler2/2.0.1.crate')));
  assert.ok(progress.some(item => item.stage === 'verified' && item.version === '2.0.1'));
});

test('deep verification detects remote archive bytes that do not match the sparse checksum', async t => {
  const fixture = await createFixture(t);
  mockRegistryFetch(fixture, { archiveBytes: Buffer.from('tampered public archive') });

  const result = await handlers.get('cratevault:verify-published-registry')(verifyEvent().event, { deep: true });

  assert.equal(result.checked, 0);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].error, /archive bytes do not match the sparse index checksum/);
});

test('can cancel a long-running streamed verification', async t => {
  const fixture = await createFixture(t);
  let archiveRequestStarted;
  const started = new Promise(resolve => { archiveRequestStarted = resolve; });
  global.fetch = async (url, options = {}) => {
    if (String(url) === `${fixture.base}/index/config.json`) return Response.json({ dl: `${fixture.base}/crates/{crate}/{version}.crate` });
    if (String(url) === `${fixture.base}/index/ad/le/adler2`) return new Response(JSON.stringify(fixture.record));
    if (String(url) === `${fixture.base}/crates/adler2/2.0.1.crate`) {
      archiveRequestStarted();
      return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
    }
    throw new Error(`Unexpected URL ${url}`);
  };
  const { event } = verifyEvent();
  const verification = handlers.get('cratevault:verify-published-registry')(event, { deep: true });
  await started;

  assert.equal(await handlers.get('cratevault:cancel-registry-verification')(event), true);
  const result = await verification;

  assert.equal(result.cancelled, true);
  assert.equal(result.checked, 0);
  assert.deepEqual(result.errors, []);
  assert.equal(await handlers.get('cratevault:cancel-registry-verification')(event), false);
});

test('reports a mismatch between the published index and local archive', async t => {
  const fixture = await createFixture(t);
  mockRegistryFetch(fixture, { record: { ...fixture.record, cksum: 'f'.repeat(64) } });

  const result = await handlers.get('cratevault:verify-published-registry')(verifyEvent().event);

  assert.equal(result.checked, 0);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].error, /checksum differs from the local verified archive/);
});

test('rejects a published download template that points outside the configured GitHub repo', async t => {
  const fixture = await createFixture(t);
  global.fetch = async url => {
    if (String(url) === `${fixture.base}/index/config.json`) return Response.json({ dl: 'http://127.0.0.1/{crate}/{version}.crate' });
    throw new Error('No other request should be made for an invalid template.');
  };

  await assert.rejects(handlers.get('cratevault:verify-published-registry')(verifyEvent().event), /must use this repository\/branch/);
});
