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
const activeRegistryVerifications = new Map();
const activeDownloads = new Map();

function isCratesIoRegistrySource(source) {
  return source === 'registry+https://github.com/rust-lang/crates.io-index' || source === 'sparse+https://index.crates.io/';
}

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
const defaultRegistry = { repository: 'Ulyanique/CratesVault', branch: 'main' };
async function readSettings() {
  try { return JSON.parse(await fs.readFile(settingsFile(), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return {}; throw error; }
}
async function writeSettings(patch) {
  const file = settingsFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify({ ...await readSettings(), ...patch }, null, 2));
  await fs.rename(temp, file);
}
async function getStorageRoot() {
  const settings = await readSettings();
  return typeof settings.storageRoot === 'string' && path.isAbsolute(settings.storageRoot) ? path.resolve(settings.storageRoot) : defaultStorageRoot();
}
async function getRegistrySettings() {
  const settings = await readSettings();
  return {
    repository: typeof settings.registryRepository === 'string' ? settings.registryRepository : defaultRegistry.repository,
    branch: typeof settings.registryBranch === 'string' ? settings.registryBranch : defaultRegistry.branch
  };
}
async function saveStorageRoot(storageRoot) { await writeSettings({ storageRoot }); }
function validateRegistrySettings(repository, branch) {
  if (typeof repository !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error('Repository must have the form owner/name.');
  if (typeof branch !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(branch) || branch.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Branch contains unsupported characters.');
  return { repository, branch };
}
async function writeSparseConfig(storageRoot, settings) {
  settings ||= await getRegistrySettings();
  const { repository, branch } = validateRegistrySettings(settings.repository, settings.branch);
  const base = `https://raw.githubusercontent.com/${repository}/${branch}`;
  const indexDir = path.join(storageRoot, 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(path.join(indexDir, 'config.json'), JSON.stringify({ dl: `${base}/crates/{crate}/{version}.crate` }, null, 2));
  return `${base}/index/`;
}
function sparseIndexPath(name) {
  const crate = name.toLowerCase();
  if (crate.length === 1) return `1/${crate}`;
  if (crate.length === 2) return `2/${crate}`;
  if (crate.length === 3) return `3/${crate[0]}/${crate}`;
  return `${crate.slice(0, 2)}/${crate.slice(2, 4)}/${crate}`;
}
async function upstreamIndexLines(name, cache, signal) {
  const crate = name.toLowerCase();
  if (!cache.has(crate)) {
    const url = `https://index.crates.io/${sparseIndexPath(crate)}`;
    const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`crates.io sparse index returned ${response.status} for ${name} (${response.statusText}).`);
    const text = await response.text();
    const records = text.split(/\r?\n/).filter(Boolean).map(line => {
      try { return { line, record: JSON.parse(line) }; } catch { return null; }
    }).filter(Boolean);
    cache.set(crate, records);
  }
  return cache.get(crate);
}
async function writeSparseRecords(storageRoot, name, recordLines, { merge = true } = {}) {
  const relative = sparseIndexPath(name);
  const file = path.join(storageRoot, 'index', ...relative.split('/'));
  await fs.mkdir(path.dirname(file), { recursive: true });
  let records = [];
  if (merge) {
    try { records = (await fs.readFile(file, 'utf8')).split(/\r?\n/).filter(Boolean); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const byVersion = new Map(records.map(line => { const parsed = JSON.parse(line); return [parsed.vers, line]; }));
  for (const line of recordLines) {
    const record = JSON.parse(line);
    byVersion.set(record.vers, line);
  }
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${[...byVersion.values()].join('\n')}\n`);
  await fs.rename(temp, file);
}
async function storeSparseRecord(storageRoot, name, recordLine) {
  return writeSparseRecords(storageRoot, name, [recordLine]);
}
async function pruneSparseIndex(storageRoot, archivesByName, failedNames) {
  const indexRoot = path.join(storageRoot, 'index');
  async function visit(dir) {
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    for (const entry of entries) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory() && !entry.isSymbolicLink()) { await visit(file); continue; }
      if (!entry.isFile() || entry.name === 'config.json') continue;
      const lines = (await fs.readFile(file, 'utf8')).split(/\r?\n/).filter(Boolean);
      const retained = lines.filter(line => {
        const record = JSON.parse(line);
        const key = typeof record.name === 'string' ? record.name.toLowerCase() : '';
        if (failedNames.has(key)) return true;
        const available = archivesByName.get(key);
        return Boolean(available && available.some(item => item.version === record.vers));
      });
      if (retained.length) {
        if (retained.length !== lines.length) {
          const temp = `${file}.${process.pid}.tmp`;
          await fs.writeFile(temp, `${retained.join('\n')}\n`);
          await fs.rename(temp, file);
        }
      } else await fs.rm(file, { force: true });
    }
  }
  await visit(indexRoot);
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
ipcMain.handle('cratevault:get-registry-settings', async () => {
  const settings = await getRegistrySettings();
  const { repository, branch } = validateRegistrySettings(settings.repository, settings.branch);
  return { ...settings, indexUrl: `https://raw.githubusercontent.com/${repository}/${branch}/index/` };
});
ipcMain.handle('cratevault:save-registry-settings', async (_event, input) => {
  const settings = validateRegistrySettings(input?.repository, input?.branch);
  await writeSettings({ registryRepository: settings.repository, registryBranch: settings.branch });
  const indexUrl = await writeSparseConfig(await getStorageRoot(), settings);
  return { ...settings, indexUrl };
});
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
  await writeSparseConfig(selected);
  return { root: selected, crates: path.join(selected, 'crates') };
});

ipcMain.handle('cratevault:download', async (event, items) => {
  if (!Array.isArray(items) || items.length === 0 || items.length > 5000) throw new Error('Select between 1 and 5,000 crates.');
  if (activeDownloads.has(event.sender.id)) throw new Error('A crate download is already running in this window.');
  const controller = new AbortController();
  activeDownloads.set(event.sender.id, controller);
  const cancelOnDestroy = () => controller.abort();
  event.sender.once?.('destroyed', cancelOnDestroy);
  try {
  const storageRoot = await getStorageRoot();
  const root = path.join(storageRoot, 'crates');
  const registrySettings = await getRegistrySettings();
  const registryIndexUrl = await writeSparseConfig(storageRoot, registrySettings);
  const indexCache = new Map();
  const results = [];
  const sendProgress = (data) => {
    if (!event.sender.isDestroyed()) event.sender.send('cratevault:download-progress', data);
  };
  sendProgress({ completed: 0, total: items.length, stage: 'starting' });
  for (let index = 0; index < items.length; index++) {
    if (controller.signal.aborted) break;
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
      const records = await upstreamIndexLines(name, indexCache, controller.signal);
      const indexEntry = records.find(entry => entry.record.name.toLowerCase() === name.toLowerCase() && entry.record.vers === version);
      if (!indexEntry || typeof indexEntry.record.cksum !== 'string' || !/^[a-f0-9]{64}$/i.test(indexEntry.record.cksum)) throw new Error(`Version ${version} was not found in the crates.io sparse index.`);
      const checksum = indexEntry.record.cksum.toLowerCase();
      if (item.checksum !== undefined && (typeof item.checksum !== 'string' || !/^[a-f0-9]{64}$/i.test(item.checksum) || item.checksum.toLowerCase() !== checksum)) throw new Error('Cargo.lock checksum does not match crates.io index.');
      try {
        const existing = await fs.readFile(destination);
        const existingHash = crypto.createHash('sha256').update(existing).digest('hex');
        if (existingHash === checksum) {
          await storeSparseRecord(storageRoot, name, indexEntry.line);
          results.push({ name, version, status: 'already-present', path: destination });
          sendProgress({ ...current, completed: index + 1, stage: 'completed', status: 'already-present', bytes: existing.length });
          continue;
        }
        await fs.unlink(destination);
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const url = `https://static.crates.io/crates/${encodeURIComponent(name)}/${encodeURIComponent(name)}-${encodeURIComponent(version)}.crate`;
      sendProgress({ ...current, stage: 'connecting' });
      const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]) });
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
      await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(temporary, { flags: 'wx' }), { signal: controller.signal });
      sendProgress({ ...current, stage: 'verifying', bytes, contentLength });
      const actual = hash.digest('hex');
      if (actual !== checksum.toLowerCase()) throw new Error('SHA-256 verification failed; archive was discarded.');
      await fs.rename(temporary, destination);
      await storeSparseRecord(storageRoot, name, indexEntry.line);
      results.push({ name, version, status: 'verified', path: destination, bytes });
      sendProgress({ ...current, completed: index + 1, stage: 'completed', status: 'verified', bytes, contentLength });
    } catch (error) {
      if (temporary) await fs.rm(temporary, { force: true }).catch(() => {});
      if (controller.signal.aborted) {
        sendProgress({ ...current, completed: index, stage: 'canceled' });
        break;
      }
      const message = error instanceof Error ? error.message : String(error);
      results.push({ name, version, status: 'failed', error: message });
      sendProgress({ ...current, completed: index + 1, stage: 'failed', error: message });
    }
  }
  return { results, storagePath: root, registryIndexUrl, canceled: controller.signal.aborted };
  } finally {
    activeDownloads.delete(event.sender.id);
    event.sender.removeListener?.('destroyed', cancelOnDestroy);
  }
});

ipcMain.handle('cratevault:cancel-download', (event) => {
  const controller = activeDownloads.get(event.sender.id);
  if (!controller) return false;
  controller.abort();
  return true;
});

ipcMain.handle('cratevault:rebuild-registry-index', async (event) => {
  const storageRoot = await getStorageRoot();
  const cratesRoot = path.join(storageRoot, 'crates');
  const registrySettings = await getRegistrySettings();
  const indexUrl = await writeSparseConfig(storageRoot, registrySettings);
  const archives = [];
  try {
    for (const crateEntry of await fs.readdir(cratesRoot, { withFileTypes: true })) {
      if (!crateEntry.isDirectory() || crateEntry.isSymbolicLink()) continue;
      for (const archiveEntry of await fs.readdir(path.join(cratesRoot, crateEntry.name), { withFileTypes: true })) {
        if (archiveEntry.isFile() && archiveEntry.name.endsWith('.crate')) archives.push({ name: crateEntry.name, version: archiveEntry.name.slice(0, -6), path: path.join(cratesRoot, crateEntry.name, archiveEntry.name) });
      }
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const groups = [...new Map(archives.map(item => [item.name.toLowerCase(), item.name])).entries()];
  const byName = new Map();
  for (const item of archives) {
    const key = item.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(item);
  }
  const cache = new Map();
  const errors = [];
  const failedNames = new Set();
  let indexed = 0;
  for (let i = 0; i < groups.length; i++) {
    const [, name] = groups[i];
    const send = data => { if (!event.sender.isDestroyed()) event.sender.send('cratevault:index-progress', data); };
    send({ completed: i, total: groups.length, name, stage: 'fetching' });
    try {
      const records = await upstreamIndexLines(name, cache);
      const recordLines = [];
      for (const item of byName.get(name.toLowerCase())) {
        const entry = records.find(candidate => candidate.record.vers === item.version);
        if (!entry || typeof entry.record.cksum !== 'string') throw new Error(`No crates.io index record for ${item.name} ${item.version}.`);
        const hash = crypto.createHash('sha256');
        for await (const chunk of require('node:fs').createReadStream(item.path)) hash.update(chunk);
        if (hash.digest('hex') !== entry.record.cksum.toLowerCase()) throw new Error(`Checksum mismatch for ${item.name} ${item.version}; archive was not indexed.`);
        recordLines.push(entry.line);
      }
      await writeSparseRecords(storageRoot, name, recordLines, { merge: false });
      indexed += recordLines.length;
      send({ completed: i + 1, total: groups.length, name, stage: 'completed', status: 'indexed' });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failedNames.add(name.toLowerCase());
      errors.push({ name, error: message });
      send({ completed: i + 1, total: groups.length, name, stage: 'failed', error: message });
    }
  }
  await pruneSparseIndex(storageRoot, byName, failedNames);
  return { indexed, crateNames: groups.length, errors, indexUrl };
});

ipcMain.handle('cratevault:verify-published-registry', async (event, options = {}) => {
  const senderId = event.sender.id;
  if (activeRegistryVerifications.has(senderId)) throw new Error('A registry verification is already running in this window.');
  const controller = new AbortController();
  const cancelOnDestroy = () => controller.abort();
  event.sender.once?.('destroyed', cancelOnDestroy);
  activeRegistryVerifications.set(senderId, controller);
  try {
  const deep = options?.deep === true;
  const fetchSignal = timeout => AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]);
  const storedSettings = await getRegistrySettings();
  const settings = validateRegistrySettings(storedSettings.repository, storedSettings.branch);
  const base = `https://raw.githubusercontent.com/${settings.repository}/${settings.branch}`;
  const indexUrl = `${base}/index/`;
  const configResponse = await fetch(`${indexUrl}config.json`, { headers: { 'User-Agent': USER_AGENT }, redirect: 'error', signal: fetchSignal(30000) });
  if (!configResponse.ok) throw new Error(`Published registry config returned HTTP ${configResponse.status}. Check the repository, branch, and published index/config.json.`);
  let config;
  try { config = await configResponse.json(); }
  catch { throw new Error('Published index/config.json is not valid JSON.'); }
  if (typeof config?.dl !== 'string' || !config.dl.startsWith(`${base}/crates/`) || !config.dl.includes('{crate}') || !config.dl.includes('{version}')) {
    throw new Error('Published config.json must use this repository/branch and provide {crate} and {version} download placeholders.');
  }

  const storageRoot = await getStorageRoot();
  const cratesRoot = path.join(storageRoot, 'crates');
  const archives = [];
  try {
    for (const crateEntry of await fs.readdir(cratesRoot, { withFileTypes: true })) {
      if (!crateEntry.isDirectory() || crateEntry.isSymbolicLink()) continue;
      for (const archiveEntry of await fs.readdir(path.join(cratesRoot, crateEntry.name), { withFileTypes: true })) {
        if (!archiveEntry.isFile() || !archiveEntry.name.endsWith('.crate')) continue;
        const archivePath = path.join(cratesRoot, crateEntry.name, archiveEntry.name);
        const stat = await fs.lstat(archivePath);
        if (stat.isFile() && !stat.isSymbolicLink()) archives.push({ name: crateEntry.name, version: archiveEntry.name.slice(0, -6), path: archivePath });
      }
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }

  const indexCache = new Map();
  const getPublishedRecords = name => {
    const key = name.toLowerCase();
    if (!indexCache.has(key)) indexCache.set(key, (async () => {
      const response = await fetch(`${indexUrl}${sparseIndexPath(name)}`, { headers: { 'User-Agent': USER_AGENT }, redirect: 'error', signal: fetchSignal(30000) });
      if (!response.ok) throw new Error(`Published sparse index returned HTTP ${response.status}.`);
      return (await response.text()).split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
    })());
    return indexCache.get(key);
  };
  const progressChannel = 'cratevault:registry-verify-progress';
  const send = data => { if (!event.sender.isDestroyed()) event.sender.send(progressChannel, data); };
  let cursor = 0;
  let completed = 0;
  let checked = 0;
  const errors = [];
  const concurrency = Math.min(6, archives.length);
  async function checkArchive(item) {
    const records = await getPublishedRecords(item.name);
    const record = records.find(candidate => candidate.vers === item.version);
    if (!record || typeof record.cksum !== 'string' || !/^[a-f0-9]{64}$/i.test(record.cksum)) throw new Error('Published sparse index has no valid checksum record for this version.');
    const hash = crypto.createHash('sha256');
    for await (const chunk of require('node:fs').createReadStream(item.path)) hash.update(chunk);
    if (hash.digest('hex') !== record.cksum.toLowerCase()) throw new Error('Published index checksum differs from the local verified archive. Rebuild and republish the index.');

    const prefix = sparseIndexPath(item.name).split('/').slice(0, -1).join('/');
    const download = config.dl
      .replaceAll('{crate}', encodeURIComponent(item.name.toLowerCase()))
      .replaceAll('{version}', encodeURIComponent(item.version))
      .replaceAll('{prefix}', prefix)
      .replaceAll('{lowerprefix}', prefix.toLowerCase());
    if (/[{}]/.test(download)) throw new Error('Published download URL contains an unsupported placeholder.');
    const downloadUrl = new URL(download);
    const expectedBase = new URL(`${base}/crates/`);
    if (downloadUrl.origin !== expectedBase.origin || !downloadUrl.pathname.startsWith(expectedBase.pathname)) throw new Error('Published download URL points outside the configured GitHub repository.');
    if (!deep) {
      let response = await fetch(downloadUrl, { method: 'HEAD', headers: { 'User-Agent': USER_AGENT }, redirect: 'error', signal: fetchSignal(30000) });
      if (response.status === 405 || response.status === 501) {
        response = await fetch(downloadUrl, { headers: { 'User-Agent': USER_AGENT, Range: 'bytes=0-0' }, redirect: 'error', signal: fetchSignal(30000) });
        await response.body?.cancel();
      }
      if (!response.ok) throw new Error(`Published crate archive returned HTTP ${response.status}.`);
      return;
    }

    const response = await fetch(downloadUrl, { headers: { 'User-Agent': USER_AGENT }, redirect: 'error', signal: fetchSignal(120000) });
    if (!response.ok) throw new Error(`Published crate archive returned HTTP ${response.status}.`);
    if (!response.body) throw new Error('Published archive response did not contain a readable body.');
    const expectedBytes = Number(response.headers.get('content-length')) || undefined;
    const downloadHash = crypto.createHash('sha256');
    let bytes = 0;
    let lastReport = 0;
    for await (const chunk of Readable.fromWeb(response.body)) {
      downloadHash.update(chunk);
      bytes += chunk.length;
      const now = Date.now();
      if (now - lastReport >= 150) {
        lastReport = now;
        send({ completed, total: archives.length, name: item.name, version: item.version, stage: 'downloading', bytes, contentLength: expectedBytes });
      }
    }
    if (downloadHash.digest('hex') !== record.cksum.toLowerCase()) throw new Error('Published crate archive bytes do not match the sparse index checksum.');
  }
  async function worker() {
    while (!controller.signal.aborted) {
      const index = cursor++;
      if (index >= archives.length) return;
      const item = archives[index];
      try { await checkArchive(item); checked++; }
      catch (error) {
        if (controller.signal.aborted) return;
        errors.push({ name: item.name, version: item.version, error: error instanceof Error ? error.message : String(error) });
      }
      completed++;
      send({ completed, total: archives.length, name: item.name, version: item.version, stage: errors.some(itemError => itemError.name === item.name && itemError.version === item.version) ? 'failed' : 'verified' });
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return { checked, total: archives.length, errors, cancelled: controller.signal.aborted, indexUrl, repository: settings.repository, branch: settings.branch };
  } catch (error) {
    if (controller.signal.aborted) return { checked: 0, total: 0, errors: [], cancelled: true, indexUrl: '', repository: '', branch: '' };
    throw error;
  } finally {
    event.sender.removeListener?.('destroyed', cancelOnDestroy);
    if (activeRegistryVerifications.get(senderId) === controller) activeRegistryVerifications.delete(senderId);
  }
});
ipcMain.handle('cratevault:cancel-registry-verification', (event) => {
  const controller = activeRegistryVerifications.get(event.sender.id);
  if (!controller) return false;
  controller.abort();
  return true;
});

ipcMain.handle('cratevault:export-vendor', async (_event, { items, lockText }) => {
  if (!Array.isArray(items) || items.length === 0 || items.length > 5000) throw new Error('No locked crates selected, or package count exceeds 5,000.');
  if (typeof lockText !== 'string' || lockText.length > 5 * 1024 * 1024) throw new Error('Cargo.lock is missing or exceeds 5 MB. Re-import the lockfile.');
  const lock = parseToml(lockText);
  if (!Array.isArray(lock.package)) throw new Error('Cargo.lock has no [[package]] entries.');
  const allPackages = lock.package;
  const unsupported = allPackages.filter(p => typeof p.source === 'string' && !isCratesIoRegistrySource(p.source));
  if (unsupported.length) throw new Error(`Cannot create a complete offline package: Cargo.lock has ${unsupported.length} Git or non-crates.io registry package(s).`);
  const expected = allPackages.filter(p => typeof p.source === 'string' && isCratesIoRegistrySource(p.source));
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
