const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cratevault', Object.freeze({
  downloadCrates: (items) => ipcRenderer.invoke('cratevault:download', items),
  onDownloadProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('cratevault:download-progress', listener);
    return () => ipcRenderer.removeListener('cratevault:download-progress', listener);
  },
  exportVendor: (items, lockText) => ipcRenderer.invoke('cratevault:export-vendor', { items, lockText }),
  selectProjectFolder: () => ipcRenderer.invoke('cratevault:select-project'),
  getStorageLocation: () => ipcRenderer.invoke('cratevault:get-storage-location'),
  getStorageInventory: () => ipcRenderer.invoke('cratevault:get-storage-inventory'),
  chooseStorageLocation: () => ipcRenderer.invoke('cratevault:choose-storage-location')
}));
