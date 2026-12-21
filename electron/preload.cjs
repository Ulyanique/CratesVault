const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cratevault', Object.freeze({
  downloadCrates: (items) => ipcRenderer.invoke('cratevault:download', items),
  exportVendor: (items, lockText) => ipcRenderer.invoke('cratevault:export-vendor', { items, lockText }),
  selectProjectFolder: () => ipcRenderer.invoke('cratevault:select-project')
}));
