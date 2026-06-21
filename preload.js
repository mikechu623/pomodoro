const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  notify: (title, body) => ipcRenderer.invoke('notify', { title, body }),
  flashWindow: () => ipcRenderer.invoke('flash-window'),
  setProgress: (value) => ipcRenderer.invoke('set-progress', value)
});
