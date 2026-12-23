const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cratevault', Object.freeze({
  downloadCrates: (items) => ipcRenderer.invoke('cratevault:download', items),
  cancelDownload: () => ipcRenderer.invoke('cratevault:cancel-download'),
  onDownloadProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('cratevault:download-progress', listener);
    return () => ipcRenderer.removeListener('cratevault:download-progress', listener);
  },
  exportVendor: (items, lockText) => ipcRenderer.invoke('cratevault:export-vendor', { items, lockText }),
  selectProjectFolder: () => ipcRenderer.invoke('cratevault:select-project'),
  getStorageLocation: () => ipcRenderer.invoke('cratevault:get-storage-location'),
  getStorageInventory: () => ipcRenderer.invoke('cratevault:get-storage-inventory'),
  getRegistrySettings: () => ipcRenderer.invoke('cratevault:get-registry-settings'),
  saveRegistrySettings: (settings) => ipcRenderer.invoke('cratevault:save-registry-settings', settings),
  rebuildRegistryIndex: () => ipcRenderer.invoke('cratevault:rebuild-registry-index'),
  verifyPublishedRegistry: () => ipcRenderer.invoke('cratevault:verify-published-registry', { deep: false }),
  verifyPublishedRegistryBytes: () => ipcRenderer.invoke('cratevault:verify-published-registry', { deep: true }),
  cancelRegistryVerification: () => ipcRenderer.invoke('cratevault:cancel-registry-verification'),
  onRegistryProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('cratevault:index-progress', listener);
    return () => ipcRenderer.removeListener('cratevault:index-progress', listener);
  },
  onRegistryVerifyProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('cratevault:registry-verify-progress', listener);
    return () => ipcRenderer.removeListener('cratevault:registry-verify-progress', listener);
  },
  chooseStorageLocation: () => ipcRenderer.invoke('cratevault:choose-storage-location')
}));
