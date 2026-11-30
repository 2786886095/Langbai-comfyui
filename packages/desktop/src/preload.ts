import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('langbaiDesktop', {
  isDesktop: true,
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  close: () => ipcRenderer.send('window:close'),
  selectDirectory: () => ipcRenderer.invoke('dialog:select-directory') as Promise<string | null>,
});
