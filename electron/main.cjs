const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const USER_AGENT = 'CrateVault/0.1 (local Rust dependency manager)';
let mainWindow;

function safePart(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_+.-]+$/.test(value) || value === '.' || value === '..') {
    throw new Error(`Invalid ${label}.`);
  }
  return value;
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

ipcMain.handle('cratevault:download', async (_event, items) => {
  if (!Array.isArray(items) || items.length === 0 || items.length > 500) throw new Error('Select between 1 and 500 crates.');
  const root = path.join(app.getPath('userData'), 'storage', 'crates');
  const results = [];
  for (const item of items) {
    const name = safePart(item?.name, 'crate name');
    const version = safePart(item?.version, 'crate version');
    const dir = path.join(root, name);
    const destination = path.join(dir, `${version}.crate`);
    const temporary = `${destination}.${process.pid}.part`;
    try {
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
        if (existingHash === checksum.toLowerCase()) { results.push({ name, version, status: 'already-present', path: destination }); continue; }
        await fs.unlink(destination);
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const url = `https://static.crates.io/crates/${encodeURIComponent(name)}/${encodeURIComponent(name)}-${encodeURIComponent(version)}.crate`;
      const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(120000) });
      if (!response.ok) throw new Error(`Archive download returned ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      const actual = crypto.createHash('sha256').update(bytes).digest('hex');
      if (actual !== checksum.toLowerCase()) throw new Error('SHA-256 verification failed; archive was discarded.');
      await fs.writeFile(temporary, bytes, { flag: 'wx' });
      await fs.rename(temporary, destination);
      results.push({ name, version, status: 'verified', path: destination, bytes: bytes.length });
    } catch (error) {
      await fs.rm(temporary, { force: true }).catch(() => {});
      results.push({ name, version, status: 'failed', error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { results, storagePath: root };
});

app.whenReady().then(() => { createWindow(); app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); }); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
