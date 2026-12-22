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
    getPath: key => path.join(globalThis.__cratevaultTestRoot, key),
    getAppPath: () => globalThis.__cratevaultTestRoot,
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

const recordPath = path.join('index', 'ad', 'le', 'adler2');
const stalePath = path.join('index', '3', 'g', 'gone');
const checksum = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function prepareRegistry(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cratevault-index-test-'));
  t.after(async () => fs.rm(root, { recursive: true, force: true }));
  globalThis.__cratevaultTestRoot = root;
  process.env.CRATEVAULT_REPO_ROOT = root;
  const archive = Buffer.from('fixture archive bytes');
  const archivePath = path.join(root, 'crates', 'adler2', '2.0.1.crate');
  await fs.mkdir(path.dirname(archivePath), { recursive: true });
  await fs.writeFile(archivePath, archive);
  await fs.mkdir(path.dirname(path.join(root, recordPath)), { recursive: true });
  await fs.mkdir(path.dirname(path.join(root, stalePath)), { recursive: true });
  const oldRecord = JSON.stringify({ name: 'adler2', vers: '0.1.0', deps: [], cksum: '0'.repeat(64), features: {}, yanked: false });
  await fs.writeFile(path.join(root, recordPath), `${oldRecord}\n`);
  await fs.writeFile(path.join(root, stalePath), `${JSON.stringify({ name: 'gone', vers: '1.0.0', deps: [], cksum: '0'.repeat(64), features: {}, yanked: false })}\n`);
  const currentRecord = JSON.stringify({ name: 'adler2', vers: '2.0.1', deps: [], cksum: checksum(archive), features: {}, yanked: false });
  return { root, archive, currentRecord };
}

function ipcEvent() {
  const progress = [];
  return {
    progress,
    event: { sender: { isDestroyed: () => false, send: (_name, data) => progress.push(data) } }
  };
}

test('registry rebuild replaces stale versions and removes entries without local archives', async t => {
  const { root, currentRecord } = await prepareRegistry(t);
  globalThis.fetch = async () => new Response(currentRecord, { status: 200 });
  const { event, progress } = ipcEvent();

  const result = await handlers.get('cratevault:rebuild-registry-index')(event);

  assert.equal(result.indexed, 1);
  assert.deepEqual(result.errors, []);
  const records = (await fs.readFile(path.join(root, recordPath), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(records.map(record => record.vers), ['2.0.1']);
  await assert.rejects(fs.stat(path.join(root, stalePath)), { code: 'ENOENT' });
  assert.ok(progress.some(item => item.stage === 'completed' && item.name === 'adler2'));
});

test('registry rebuild keeps the previous crate record when checksum verification fails', async t => {
  const { root } = await prepareRegistry(t);
  const recordWithBadChecksum = JSON.stringify({ name: 'adler2', vers: '2.0.1', deps: [], cksum: 'f'.repeat(64), features: {}, yanked: false });
  globalThis.fetch = async () => new Response(recordWithBadChecksum, { status: 200 });
  const previous = await fs.readFile(path.join(root, recordPath), 'utf8');
  const { event, progress } = ipcEvent();

  const result = await handlers.get('cratevault:rebuild-registry-index')(event);

  assert.equal(result.indexed, 0);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].error, /Checksum mismatch/);
  assert.equal(await fs.readFile(path.join(root, recordPath), 'utf8'), previous);
  await assert.rejects(fs.stat(path.join(root, stalePath)), { code: 'ENOENT' });
  assert.ok(progress.some(item => item.stage === 'failed' && item.name === 'adler2'));
});
