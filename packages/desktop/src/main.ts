import { app, BrowserWindow, ipcMain, shell } from 'electron';
import path from 'node:path';
import net from 'node:net';
import { spawn, ChildProcess } from 'node:child_process';

let mainWindow: BrowserWindow | null = null;
let serverProcess: ChildProcess | null = null;
let serverPort = 3900;

function findAvailablePort(startPort: number): Promise<number> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => resolve(findAvailablePort(startPort + 1)));
    srv.listen(startPort, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : startPort;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServer(port: number, retries = 40): Promise<void> {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
}

async function startEmbeddedServer(): Promise<number> {
  serverPort = await findAvailablePort(3900);
  const appBase = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
  const serverEntry = path.join(appBase, 'bundled', 'server.cjs');
  const webDist = path.join(appBase, 'bundled', 'web');
  const dataDir = path.join(app.getPath('userData'), 'workbench-data');

  serverProcess = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      LANGBAI_PORT: String(serverPort),
      LANGBAI_WEB_DIST: webDist,
      LANGBAI_DATA_DIR: dataDir,
    },
    stdio: 'pipe',
    windowsHide: true,
  });

  serverProcess.stderr?.on('data', (d) => {
    console.error('[server]', String(d));
  });

  await waitForServer(serverPort);
  return serverPort;
}

function createWindow(port: number) {
  const appBase = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
  const iconPath = path.join(appBase, 'assets', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    frame: false,
    icon: iconPath,
    backgroundColor: '#16181D',
    show: false,
    title: 'Langbai ComfyUI Workbench',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  void mainWindow.loadURL(`http://127.0.0.1:${port}`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.on('window:minimize', () => mainWindow?.minimize());
ipcMain.on('window:toggle-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window:close', () => mainWindow?.close());

app.whenReady().then(async () => {
  const port = await startEmbeddedServer();
  createWindow(port);
});

app.on('window-all-closed', () => {
  if (serverProcess) {
    serverProcess.kill('SIGTERM');
    serverProcess = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
