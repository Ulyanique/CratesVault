const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');
const tar = require('tar');

const handlers = new Map();
const electron = {
  app: {
    isPackaged: false,
    getPath: key => path.join(globalThis.__cratevaultVendorRoot, key),
    getAppPath: () => globalThis.__cratevaultVendorRoot,
    whenReady: () => new Promise(() => {}),
    on() {}
  },
  BrowserWindow: class {},
  dialog: {
    showSaveDialog: async () => ({ canceled: false, filePath: path.join(globalThis.__cratevaultVendorRoot, 'offline-vendor.zip') })
  },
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

async function createFixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cratevault-vendor-test-'));
  t.after(async () => fs.rm(root, { recursive: true, force: true }));
  globalThis.__cratevaultVendorRoot = root;
  process.env.CRATEVAULT_REPO_ROOT = root;
  const crateName = 'adler2';
  const version = '2.0.1';
  const packageDir = path.join(root, 'fixture', `${crateName}-${version}`);
  const archivePath = path.join(root, 'crates', crateName, `${version}.crate`);
  await fs.mkdir(path.join(packageDir, 'src'), { recursive: true });
  await fs.mkdir(path.dirname(archivePath), { recursive: true });
  await fs.writeFile(path.join(packageDir, 'Cargo.toml'), '[package]\nname = "adler2"\nversion = "2.0.1"\nedition = "2021"\n');
  await fs.writeFile(path.join(packageDir, 'src', 'lib.rs'), 'pub fn fixture() -> u32 { 42 }\n');
  await tar.c({ cwd: path.join(root, 'fixture'), file: archivePath, gzip: true, portable: true }, [`${crateName}-${version}`]);
  const archiveBytes = await fs.readFile(archivePath);
  const checksum = sha256(archiveBytes);
  const lockText = `version = 4\n\n[[package]]\nname = "adler2"\nversion = "2.0.1"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\nchecksum = "${checksum}"\n\n[[package]]\nname = "fixture-root"\nversion = "0.1.0"\ndependencies = [\n "adler2",\n]\n`;
  return { root, crateName, version, archivePath, archiveBytes, checksum, lockText };
}

test('vendor export creates an archive from the exact locked checksum', async t => {
  const fixture = await createFixture(t);
  const result = await handlers.get('cratevault:export-vendor')({}, {
    items: [{ name: fixture.crateName, version: fixture.version, checksum: fixture.checksum }],
    lockText: fixture.lockText
  });

  assert.equal(result.canceled, false);
  assert.equal(result.crateCount, 1);
  const zip = await fs.readFile(result.path);
  assert.ok(zip.length > 100);
});

test('vendor export rejects an archive that differs from Cargo.lock checksum', async t => {
  const fixture = await createFixture(t);
  const wrongChecksum = '0'.repeat(64);

  await assert.rejects(handlers.get('cratevault:export-vendor')({}, {
    items: [{ name: fixture.crateName, version: fixture.version, checksum: wrongChecksum }],
    lockText: fixture.lockText
  }), /checksum differs from Cargo\.lock/);
  await assert.rejects(fs.stat(path.join(fixture.root, 'offline-vendor.zip')), { code: 'ENOENT' });
});

test('vendor export explicitly rejects Git and alternate registry lockfile sources', async t => {
  for (const source of ['git+https://github.com/example/lib#abc123', 'registry+https://example.org/index', 'registry+https://github.com/rust-lang/crates.io-index-attacker', 'sparse+https://index.crates.io.attacker/']) {
    const fixture = await createFixture(t);
    const lockText = fixture.lockText.replace('registry+https://github.com/rust-lang/crates.io-index', source);

    await assert.rejects(handlers.get('cratevault:export-vendor')({}, {
      items: [{ name: fixture.crateName, version: fixture.version, checksum: fixture.checksum }],
      lockText
    }), /Git or non-crates\.io registry package/);
    await assert.rejects(fs.stat(path.join(fixture.root, 'offline-vendor.zip')), { code: 'ENOENT' });
  }
});
