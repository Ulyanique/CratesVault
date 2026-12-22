const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const Module = require('node:module');

const handlers = new Map();
const electron = {
  app: {
    isPackaged: false,
    getPath: key => path.join(globalThis.__cratevaultDownloadRoot, key),
    getAppPath: () => globalThis.__cratevaultDownloadRoot,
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

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

test('canceling crate download preserves completed archives and removes the partial file', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cratevault-download-cancel-'));
  t.after(async () => {
    globalThis.fetch = originalFetch;
    delete process.env.CRATEVAULT_REPO_ROOT;
    await fs.rm(root, { recursive: true, force: true });
  });
  globalThis.__cratevaultDownloadRoot = root;
  process.env.CRATEVAULT_REPO_ROOT = root;

  const readyBytes = Buffer.from('already verified archive bytes');
  const partialBytes = Buffer.from('download that must never be finalized');
  const readyChecksum = sha256(readyBytes);
  const partialChecksum = sha256(partialBytes);
  const records = [
    { name: 'adler2', vers: '1.0.0', cksum: readyChecksum, deps: [], features: {}, yanked: false },
    { name: 'ab_glyph', vers: '0.1.0', cksum: partialChecksum, deps: [], features: {}, yanked: false }
  ];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url).startsWith('https://index.crates.io/')) return new Response(records.map(record => JSON.stringify(record)).join('\n'));
    if (String(url).startsWith('https://static.crates.io/')) {
      let timer;
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(partialBytes.subarray(0, 8));
          timer = setInterval(() => controller.enqueue(partialBytes.subarray(8)), 15);
        },
        cancel() { clearInterval(timer); }
      });
      return new Response(body, { headers: { 'content-length': '1000000' } });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const readyPath = path.join(root, 'crates', 'adler2', '1.0.0.crate');
  await fs.mkdir(path.dirname(readyPath), { recursive: true });
  await fs.writeFile(readyPath, readyBytes);

  const sender = new EventEmitter();
  sender.id = 42;
  sender.isDestroyed = () => false;
  sender.send = (_channel, progress) => {
    if (progress.name === 'ab_glyph' && progress.stage === 'downloading') {
      setImmediate(() => handlers.get('cratevault:cancel-download')({ sender }));
    }
  };
  const result = await handlers.get('cratevault:download')({ sender }, [
    { name: 'adler2', version: '1.0.0', checksum: readyChecksum },
    { name: 'ab_glyph', version: '0.1.0', checksum: partialChecksum }
  ]);

  assert.equal(result.canceled, true);
  assert.deepEqual(result.results.map(item => [item.name, item.status]), [['adler2', 'already-present']]);
  assert.deepEqual(await fs.readFile(readyPath), readyBytes);
  await assert.rejects(fs.stat(path.join(root, 'crates', 'ab_glyph', '0.1.0.crate')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(path.join(root, 'crates', 'ab_glyph', `0.1.0.crate.${process.pid}.part`)), { code: 'ENOENT' });
  assert.equal(handlers.get('cratevault:cancel-download')({ sender }), false, 'download controller is cleared after cancellation');
});
