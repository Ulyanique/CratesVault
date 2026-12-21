const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const os = require('node:os');
const { createWriteStream } = require('node:fs');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { randomUUID } = require('node:crypto');
const tar = require('tar');
const yazl = require('yazl');
const { parse: parseToml } = require('smol-toml');

const USER_AGENT = 'CrateVault/0.1 (local Rust dependency manager)';
let mainWindow;

function safePart(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_+.-]+$/.test(value) || value === '.' || value === '..') {
    throw new Error(`Invalid ${label}.`);
  }
  return value;
}

const defaultStorageRoot = () => {
  const repoRoot = process.env.CRATEVAULT_REPO_ROOT;
  if (repoRoot && path.isAbsolute(repoRoot)) return path.resolve(repoRoot);
  // In development, keep archives alongside the CrateVault checkout so they can
  // be reviewed and committed to the public crate repository. Packaged apps are
  // usually installed in a read-only location, so use a writable user directory.
  return app.isPackaged ? path.join(app.getPath('userData'), 'storage') : app.getAppPath();
};
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
async function getStorageRoot() {
  try {
    const settings = JSON.parse(await fs.readFile(settingsFile(), 'utf8'));
    if (typeof settings.storageRoot === 'string' && path.isAbsolute(settings.storageRoot)) return path.resolve(settings.storageRoot);
  } catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
  return defaultStorageRoot();
}
async function saveStorageRoot(storageRoot) {
  const file = settingsFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify({ storageRoot }, null, 2), { flag: 'w' });
  await fs.rename(temp, file);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1040, minHeight: 680,
    backgroundColor: '#101113',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  const devUrl = process.env.CRATEVAULT_DEV_URL;
  if (devUrl) mainWindow.loadURL(devUrl);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
}

ipcMain.handle('cratevault:select-project', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { title: 'Select a Rust project folder', properties: ['openDirectory'] });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('cratevault:get-storage-location', async () => ({ root: await getStorageRoot(), crates: path.join(await getStorageRoot(), 'crates') }));
ipcMain.handle('cratevault:get-storage-inventory', async () => {
  const root = path.join(await getStorageRoot(), 'crates');
  const packages = [];
  let totalBytes = 0;
  try {
    for (const crateEntry of await fs.readdir(root, { withFileTypes: true })) {
      if (!crateEntry.isDirectory() || crateEntry.isSymbolicLink()) continue;
      const crateDir = path.join(root, crateEntry.name);
      for (const archiveEntry of await fs.readdir(crateDir, { withFileTypes: true })) {
        if (!archiveEntry.isFile() || !archiveEntry.name.endsWith('.crate')) continue;
        const archivePath = path.join(crateDir, archiveEntry.name);
        const stat = await fs.lstat(archivePath);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        totalBytes += stat.size;
        packages.push({ name: crateEntry.name, version: archiveEntry.name.slice(0, -6), bytes: stat.size, path: archivePath, modifiedAt: stat.mtimeMs });
      }
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  packages.sort((a, b) => b.modifiedAt - a.modifiedAt);
  return { root: await getStorageRoot(), cratesPath: root, count: packages.length, totalBytes, packages };
});

ipcMain.handle('cratevault:choose-storage-location', async () => {
  const current = await getStorageRoot();
  const result = await dialog.showOpenDialog(mainWindow, { title: 'Choose CrateVault storage folder', defaultPath: current, properties: ['openDirectory', 'createDirectory'] });
  if (result.canceled || !result.filePaths[0]) return null;
  const selected = path.resolve(result.filePaths[0]);
  await fs.mkdir(path.join(selected, 'crates'), { recursive: true });
  await saveStorageRoot(selected);
  return { root: selected, crates: path.join(selected, 'crates') };
});

ipcMain.handle('cratevault:download', async (event, items) => {
  if (!Array.isArray(items) || items.length === 0 || items.length > 5000) throw new Error('Select between 1 and 5,000 crates.');
  const root = path.join(await getStorageRoot(), 'crates');
  const results = [];
  const sendProgress = (data) => {
    if (!event.sender.isDestroyed()) event.sender.send('cratevault:download-progress', data);
  };
  sendProgress({ completed: 0, total: items.length, stage: 'starting' });
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    let name = typeof item?.name === 'string' ? item.name : 'crate';
    let version = typeof item?.version === 'string' ? item.version : '';
    let current = { completed: index, total: items.length, name, version, stage: 'metadata' };
    sendProgress(current);
    let destination, temporary;
    try {
      name = safePart(name, 'crate name');
      version = safePart(version, 'crate version');
      current = { ...current, name, version };
      const dir = path.join(root, name);
      destination = path.join(dir, `${version}.crate`);
      temporary = `${destination}.${process.pid}.part`;
      await fs.mkdir(dir, { recursive: true });
      const metadataResponse = await fetch(`https://crates.io/api/v1/crates/${encodeURIComponent(name)}/${encodeURIComponent(version)}`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30000) });
      if (!metadataResponse.ok) throw new Error(`crates.io metadata returned ${metadataResponse.status}`);
      const metadata = await metadataResponse.json();
      const checksum = metadata?.version?.checksum;
      if (typeof checksum !== 'string' || !/^[a-f0-9]{64}$/i.test(checksum)) throw new Error('Registry did not provide a valid SHA-256 checksum.');
      if (item.checksum !== undefined && (typeof item.checksum !== 'string' || !/^[a-f0-9]{64}$/i.test(item.checksum) || item.checksum.toLowerCase() !== checksum.toLowerCase())) throw new Error('Cargo.lock checksum does not match crates.io metadata.');
      try {
        const existing = await fs.readFile(destination);
        const existingHash = crypto.createHash('sha256').update(existing).digest('hex');
        if (existingHash === checksum.toLowerCase()) {
          results.push({ name, version, status: 'already-present', path: destination });
          sendProgress({ ...current, completed: index + 1, stage: 'completed', status: 'already-present', bytes: existing.length });
          continue;
        }
        await fs.unlink(destination);
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const url = `https://static.crates.io/crates/${encodeURIComponent(name)}/${encodeURIComponent(name)}-${encodeURIComponent(version)}.crate`;
      sendProgress({ ...current, stage: 'connecting' });
      const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(120000) });
      if (!response.ok) throw new Error(`Archive download returned ${response.status}`);
      if (!response.body) throw new Error('Download response did not contain a readable body.');
      const lengthHeader = Number(response.headers.get('content-length'));
      const contentLength = Number.isFinite(lengthHeader) && lengthHeader > 0 ? lengthHeader : undefined;
      let bytes = 0;
      let lastReport = 0;
      const hash = crypto.createHash('sha256');
      sendProgress({ ...current, stage: 'downloading', bytes: 0, contentLength });
      const meter = new Transform({ transform(chunk, _encoding, callback) {
        bytes += chunk.length;
        hash.update(chunk);
        const now = Date.now();
        if (now - lastReport >= 150) {
          lastReport = now;
          sendProgress({ ...current, stage: 'downloading', bytes, contentLength });
        }
        callback(null, chunk);
      } });
      await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(temporary, { flags: 'wx' }));
      sendProgress({ ...current, stage: 'verifying', bytes, contentLength });
      const actual = hash.digest('hex');
      if (actual !== checksum.toLowerCase()) throw new Error('SHA-256 verification failed; archive was discarded.');
      await fs.rename(temporary, destination);
      results.push({ name, version, status: 'verified', path: destination, bytes });
      sendProgress({ ...current, completed: index + 1, stage: 'completed', status: 'verified', bytes, contentLength });
    } catch (error) {
      if (temporary) await fs.rm(temporary, { force: true }).catch(() => {});
      const message = error instanceof Error ? error.message : String(error);
      results.push({ name, version, status: 'failed', error: message });
      sendProgress({ ...current, completed: index + 1, stage: 'failed', error: message });
    }
  }
  return { results, storagePath: root };
});

ipcMain.handle('cratevault:export-vendor', async (_event, { items, lockText }) => {
  if (!Array.isArray(items) || items.length === 0 || items.length > 5000) throw new Error('No locked crates selected, or package count exceeds 5,000.');
  if (typeof lockText !== 'string' || lockText.length > 5 * 1024 * 1024) throw new Error('Cargo.lock is missing or exceeds 5 MB. Re-import the lockfile.');
  const lock = parseToml(lockText);
  if (!Array.isArray(lock.package)) throw new Error('Cargo.lock has no [[package]] entries.');
  const allPackages = lock.package;
  const unsupported = allPackages.filter(p => typeof p.source === 'string' && !p.source.startsWith('registry+https://github.com/rust-lang/crates.io-index') && !p.source.startsWith('sparse+https://index.crates.io/'));
  if (unsupported.length) throw new Error(`Cannot create a complete offline package: Cargo.lock has ${unsupported.length} Git or non-crates.io registry package(s).`);
  const expected = allPackages.filter(p => typeof p.source === 'string' && (p.source.startsWith('registry+https://github.com/rust-lang/crates.io-index') || p.source.startsWith('sparse+https://index.crates.io/')));
  const byKey = new Map(items.map(item => [`${item.name}@${item.version}`, item]));
  for (const pkg of expected) {
    const key = `${pkg.name}@${pkg.version}`;
    const selected = byKey.get(key);
    if (!selected || typeof pkg.checksum !== 'string' || selected.checksum?.toLowerCase() !== pkg.checksum.toLowerCase()) throw new Error(`Selection is incomplete or checksum differs from Cargo.lock: ${key}. Re-import Cargo.lock before exporting.`);
  }
  const root = path.join(await getStorageRoot(), 'crates');
  const staging = path.join(os.tmpdir(), `cratevault-vendor-${randomUUID()}`);
  const vendor = path.join(staging, 'vendor');
  await fs.mkdir(vendor, { recursive: true });
  try {
    for (const pkg of expected) {
      const name = safePart(pkg.name, 'crate name');
      const version = safePart(pkg.version, 'crate version');
      const checksum = String(pkg.checksum).toLowerCase();
      const archive = path.join(root, name, `${version}.crate`);
      const bytes = await fs.readFile(archive);
      if (crypto.createHash('sha256').update(bytes).digest('hex') !== checksum) throw new Error(`Missing or corrupted verified archive for ${name} ${version}. Download it again.`);
      const destination = path.join(vendor, `${name}-${version}`);
      await fs.mkdir(destination, { recursive: true });
      await tar.x({ file: archive, cwd: destination, strip: 1, filter: (entryPath, entry) => {
        const normalized = entryPath.replace(/\\/g, '/');
        return !entryPath.includes('\\') && !normalized.startsWith('/') && !normalized.split('/').includes('..') && entry?.type !== 'SymbolicLink' && entry?.type !== 'Link' && entry?.type !== 'HardLink';
      } });
      const files = {};
      async function scan(dir, prefix = '') {
        for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
          const absolute = path.join(dir, entry.name);
          const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
          const stat = await fs.lstat(absolute);
          if (stat.isSymbolicLink()) throw new Error(`Archive contains a link: ${name}/${relative}`);
          if (stat.isDirectory()) await scan(absolute, relative);
          else if (stat.isFile() && entry.name !== '.cargo-checksum.json') files[relative] = crypto.createHash('sha256').update(await fs.readFile(absolute)).digest('hex');
          else throw new Error(`Archive contains an unsupported entry: ${name}/${relative}`);
        }
      }
      await scan(destination);
      if (!Object.keys(files).length) throw new Error(`Archive for ${name} ${version} contained no source files.`);
      await fs.writeFile(path.join(destination, '.cargo-checksum.json'), JSON.stringify({ files, package: checksum }));
    }
    const cargoDir = path.join(staging, '.cargo');
    await fs.mkdir(cargoDir, { recursive: true });
    await fs.writeFile(path.join(cargoDir, 'config.toml'), '[source.crates-io]\nreplace-with = "vendored-sources"\n\n[source.vendored-sources]\ndirectory = "vendor"\n\n[net]\noffline = true\n');
    await fs.writeFile(path.join(staging, 'Cargo.lock'), lockText);
    await fs.writeFile(path.join(staging, 'OFFLINE-README.txt'), 'CrateVault Cargo vendor bundle\n\nExtract this bundle into the root of the matching Rust project (merge .cargo/, vendor/, and Cargo.lock). Keep the project source and Cargo.toml alongside them. Build on a machine with the needed Rust toolchain and target installed using: cargo build --locked --offline\n\nThis bundle includes crates.io registry packages from Cargo.lock only. Git/path sources and project files are not included. Cargo build scripts run during builds as usual; downloading these archives did not execute them.\n');
    const result = await dialog.showSaveDialog(mainWindow, { title: 'Save offline Cargo vendor bundle', defaultPath: path.join(app.getPath('downloads'), 'cratevault-offline-vendor.zip'), filters: [{ name: 'ZIP archive', extensions: ['zip'] }] });
    if (result.canceled || !result.filePath) return { canceled: true };
    const zip = new yazl.ZipFile();
    const output = createWriteStream(result.filePath);
    const writing = new Promise((resolve, reject) => { output.once('close', resolve); output.once('error', reject); zip.outputStream.once('error', reject); });
    function addTree(dir, prefix = '') {
      for (const name of require('node:fs').readdirSync(dir)) {
        const absolute = path.join(dir, name);
        const relative = prefix ? `${prefix}/${name}` : name;
        if (require('node:fs').statSync(absolute).isDirectory()) addTree(absolute, relative);
        else zip.addFile(absolute, relative);
      }
    }
    addTree(staging);
    zip.end();
    zip.outputStream.pipe(output);
    await writing;
    return { canceled: false, path: result.filePath, crateCount: expected.length };
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
});

app.whenReady().then(() => { createWindow(); app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); }); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
