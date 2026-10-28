const { contextBridge, ipcRenderer } = require('electron');

// Expose the ipcRenderer for Renderer process communication
contextBridge.exposeInMainWorld('ipcRenderer', ipcRenderer);