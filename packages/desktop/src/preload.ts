import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('langbaiDesktop', {
  isDesktop: true,
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  close: () => ipcRenderer.send('window:close'),
  setCloseAction: (action: string) => ipcRenderer.send('window:set-close-action', action),
  selectDirectory: () => ipcRenderer.invoke('dialog:select-directory') as Promise<string | null>,
});
