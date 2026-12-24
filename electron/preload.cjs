const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('payme', {
  getConfig: () => ipcRenderer.invoke('payme:get-config'),
});
