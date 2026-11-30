import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron';
import path from 'node:path';
import net from 'node:net';
import { spawn, ChildProcess } from 'node:child_process';

let mainWindow: BrowserWindow | null = null;
let serverProcess: ChildProcess | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let closeAction: 'ask' | 'tray' | 'quit' = 'ask';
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

async function waitForServer(port: number, retries = 50): Promise<boolean> {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

async function startEmbeddedServer(): Promise<{ port: number; ok: boolean; stderr: string }> {
  serverPort = await findAvailablePort(3900);
  const rawBase = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
  const appBase = app.isPackaged ? rawBase.replace(/app\.asar$/i, 'app.asar.unpacked') : rawBase;
  const serverEntry = path.join(appBase, 'bundled', 'server.cjs');
  const webDist = path.join(appBase, 'bundled', 'web');
  const dataDir = path.join(app.getPath('userData'), 'workbench-data');

  let autoProxy = '';
  try {
    const resolved = await session.defaultSession.resolveProxy('https://danbooru.donmai.us/');
    const m = /(?:PROXY|HTTP|HTTPS)\s+([^\s;]+)/i.exec(resolved || '');
    if (m?.[1]) autoProxy = `http://${m[1].trim()}`;
  } catch {
    // ignore proxy resolution failure
  }

  let stderrBuf = '';
  serverProcess = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      LANGBAI_PORT: String(serverPort),
      LANGBAI_WEB_DIST: webDist,
      LANGBAI_DATA_DIR: dataDir,
      ...(autoProxy ? { LANGBAI_AUTO_PROXY: autoProxy } : {}),
    },
    stdio: 'pipe',
    windowsHide: true,
  });

  serverProcess.stderr?.on('data', (d) => {
    const chunk = String(d);
    stderrBuf += chunk;
    console.error('[server]', chunk);
  });

  const ok = await waitForServer(serverPort);
  return { port: serverPort, ok, stderr: stderrBuf };
}

function createWindow(port: number) {
  const rawBase = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
  const appBase = app.isPackaged ? rawBase.replace(/app\.asar$/i, 'app.asar.unpacked') : rawBase;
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

  mainWindow.on('close', (e) => {
    if (isQuitting) return;
    if (closeAction === 'tray') {
      e.preventDefault();
      mainWindow?.hide();
      return;
    }
    if (closeAction === 'ask') {
      e.preventDefault();
      const choice = dialog.showMessageBoxSync(mainWindow!, {
        type: 'question',
        buttons: ['最小化到系统托盘（后台继续运行）', '直接退出软件', '取消'],
        defaultId: 0,
        cancelId: 2,
        title: '关闭 Langbai ComfyUI Workbench',
        message: '希望如何关闭窗口？（可在「设置 → 音频与提示」中更改默认行为）',
      });
      if (choice === 0) {
        mainWindow?.hide();
      } else if (choice === 1) {
        isQuitting = true;
        app.quit();
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  if (!tray) {
    try {
      const trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
      tray = new Tray(trayIcon);
      tray.setToolTip('Langbai ComfyUI Workbench');
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: '显示主窗口', click: () => { mainWindow?.show(); mainWindow?.focus(); } },
          { type: 'separator' },
          { label: '退出软件', click: () => { isQuitting = true; app.quit(); } },
        ]),
      );
      tray.on('double-click', () => {
        mainWindow?.show();
        mainWindow?.focus();
      });
    } catch {
      // ignore tray creation errors on headless env
    }
  }
}

ipcMain.on('window:minimize', () => mainWindow?.minimize());
ipcMain.on('window:toggle-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window:close', () => mainWindow?.close());
ipcMain.on('window:set-close-action', (_e, action: string) => {
  if (action === 'ask' || action === 'tray' || action === 'quit') closeAction = action;
});
ipcMain.handle('dialog:select-directory', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory'],
    title: '选择 ComfyUI 根目录或模型文件夹',
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

app.whenReady().then(async () => {
  const { port, ok, stderr } = await startEmbeddedServer();
  if (!ok) {
    dialog.showErrorBox(
      'Langbai ComfyUI Workbench 启动失败',
      `内置后端服务未能在端口 ${port} 启动。\n\n${stderr.slice(0, 1000) || '请检查端口占用或防病毒拦截。'}`,
    );
    app.quit();
    return;
  }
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
