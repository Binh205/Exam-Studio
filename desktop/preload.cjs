const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('examDesktop', {
  read: () => ipcRenderer.invoke('exam:read'),
  write: (revision, data) => ipcRenderer.invoke('exam:write', revision, data),
  openDataFolder: () => ipcRenderer.invoke('exam:open-data-folder'),
  openFeedback: url => ipcRenderer.invoke('exam:open-feedback', url),
});
