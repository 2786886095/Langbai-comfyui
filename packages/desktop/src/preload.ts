import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('langbaiDesktop', {
  isDesktop: true,
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  close: () => ipcRenderer.send('window:close'),
  confirmTray: () => ipcRenderer.send('window:confirm-tray'),
  confirmQuit: () => ipcRenderer.send('window:confirm-quit'),
  setCloseAction: (action: string) => ipcRenderer.send('window:set-close-action', action),
  onCloseRequested: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('window:close-requested', handler);
    return () => ipcRenderer.removeListener('window:close-requested', handler);
  },
  selectDirectory: () => ipcRenderer.invoke('dialog:select-directory') as Promise<string | null>,
  launchUpdateInstaller: (filePath: string) =>
    ipcRenderer.invoke('app:launch-installer', filePath) as Promise<{ ok: boolean; error?: string }>,
  revealUpdateFile: (filePath: string) =>
    ipcRenderer.invoke('app:reveal-update', filePath) as Promise<{ ok: boolean }>,
});
