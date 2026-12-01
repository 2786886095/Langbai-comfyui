import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import net from 'node:net';
import { execFileSync, spawn, ChildProcess } from 'node:child_process';

let mainWindow: BrowserWindow | null = null;
let serverProcess: ChildProcess | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let cleanedUp = false;
let closeAction: 'ask' | 'tray' | 'quit' = 'ask';
let serverPort = 3900;
let activePortFile: string | null = null;

// Enforce single instance so double-clicking shortcut while minimized to tray restores existing window
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function loadSavedCloseAction(dataDir: string): 'ask' | 'tray' | 'quit' {
  try {
    const libPath = path.join(dataDir, 'library-state.json');
    if (fs.existsSync(libPath)) {
      const parsed = JSON.parse(fs.readFileSync(libPath, 'utf-8')) as {
        appConfig?: { network?: { closeAction?: string } };
      };
      const act = parsed.appConfig?.network?.closeAction;
      if (act === 'ask' || act === 'tray' || act === 'quit') return act;
    }
  } catch {
    // ignore
  }
  return 'ask';
}

function findAvailablePort(startPort: number): Promise<number> {
  return new Promise((resolve, reject) => {
    if (startPort > 65535) {
      reject(new Error('No available loopback TCP port found'));
      return;
    }
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => {
      findAvailablePort(startPort + 1).then(resolve, reject);
    });
    srv.listen(startPort, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : startPort;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServer(
  port: number,
  isChildExited: () => boolean,
  retries = 50,
): Promise<boolean> {
  for (let i = 0; i < retries; i++) {
    if (isChildExited()) return false;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const data = (await res.json().catch(() => null)) as { name?: string } | null;
        if (data?.name === 'Langbai ComfyUI Workbench') return true;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function killServerProcessTree(): void {
  const proc = serverProcess;
  serverProcess = null;
  if (!proc) return;
  try {
    if (process.platform === 'win32' && proc.pid) {
      execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
        stdio: 'ignore',
        timeout: 4000,
      });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    try {
      proc.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
}

function cleanupBeforeQuit(): void {
  if (cleanedUp) return;
  cleanedUp = true;
  if (activePortFile) {
    try {
      if (fs.existsSync(activePortFile)) fs.unlinkSync(activePortFile);
    } catch {
      // ignore
    }
  }
  killServerProcessTree();
  if (tray) {
    try {
      tray.destroy();
    } catch {
      // ignore
    }
    tray = null;
  }
}

async function startEmbeddedServer(): Promise<{ port: number; ok: boolean; stderr: string }> {
  serverPort = await findAvailablePort(3900);
  const rawBase = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
  const appBase = app.isPackaged ? rawBase.replace(/app\.asar$/i, 'app.asar.unpacked') : rawBase;
  const serverEntry = path.join(appBase, 'bundled', 'server.cjs');
  const mcpEntry = path.join(appBase, 'bundled', 'mcp-server.cjs');
  const webDist = path.join(appBase, 'bundled', 'web');
  const dataDir = path.join(app.getPath('userData'), 'workbench-data');
  closeAction = loadSavedCloseAction(dataDir);

  let autoProxy = '';
  try {
    const resolved = await Promise.race([
      session.defaultSession.resolveProxy('https://danbooru.donmai.us/'),
      new Promise<string>((r) => setTimeout(() => r(''), 1500)),
    ]);
    const m = /(PROXY|HTTP|HTTPS)\s+([^\s;]+)/i.exec(resolved || '');
    if (m?.[2]) {
      const scheme = m[1].toUpperCase() === 'HTTPS' ? 'https' : 'http';
      const hostPort = m[2].trim().replace(/^https?:\/\//i, '');
      autoProxy = `${scheme}://${hostPort}`;
    }
  } catch {
    // ignore proxy resolution failure
  }

  let stderrBuf = '';
  let childExited = false;
  const child = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      LANGBAI_PORT: String(serverPort),
      LANGBAI_WEB_DIST: webDist,
      LANGBAI_DATA_DIR: dataDir,
      LANGBAI_MCP_ENTRY: mcpEntry,
      LANGBAI_APP_VERSION: app.getVersion(),
      LANGBAI_IS_PORTABLE: process.env.PORTABLE_EXECUTABLE_FILE ? '1' : '0',
      ...(app.isPackaged ? { LANGBAI_ELECTRON_EXEC: process.execPath } : {}),
      ...(autoProxy ? { LANGBAI_AUTO_PROXY: autoProxy } : {}),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  serverProcess = child;

  // Drain stdout continuously so 64KB OS pipe buffer never deadlocks server.cjs
  child.stdout?.on('data', () => {});
  child.stderr?.on('data', (d) => {
    const chunk = String(d);
    stderrBuf += chunk;
    console.error('[server]', chunk);
  });
  child.on('error', (err) => {
    childExited = true;
    stderrBuf += `\n${err.message}`;
  });
  child.on('exit', () => {
    childExited = true;
    if (serverProcess === child) serverProcess = null;
  });

  const ok = await waitForServer(serverPort, () => childExited);
  if (ok) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      activePortFile = path.join(dataDir, 'active-port.json');
      fs.writeFileSync(
        activePortFile,
        JSON.stringify({ port: serverPort, pid: child.pid, url: `http://127.0.0.1:${serverPort}` }),
        'utf-8',
      );
    } catch {
      // ignore
    }
  } else {
    killServerProcessTree();
  }
  return { port: serverPort, ok, stderr: stderrBuf };
}

function showAndFocusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createWindow(port: number) {
  const rawBase = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
  const appBase = app.isPackaged ? rawBase.replace(/app\.asar$/i, 'app.asar.unpacked') : rawBase;
  const iconPath = path.join(appBase, 'assets', 'icon.png');
  const allowedOrigin = `http://127.0.0.1:${port}`;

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

  // Strict http/https allowlist for external links (block file://, UNC, custom protocols)
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // ignore invalid URL
    }
    return { action: 'deny' };
  });

  // Block same-tab navigation away from the local workbench origin
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(allowedOrigin)) {
      e.preventDefault();
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          void shell.openExternal(parsed.toString());
        }
      } catch {
        // ignore
      }
    }
  });

  void mainWindow.loadURL(allowedOrigin);

  mainWindow.on('close', (e) => {
    if (isQuitting) return;
    if (closeAction === 'tray') {
      e.preventDefault();
      mainWindow?.hide();
      return;
    }
    if (closeAction === 'ask') {
      // Only defer to in-app close modal if renderer is loaded and alive; otherwise quit cleanly
      if (
        mainWindow &&
        !mainWindow.isDestroyed() &&
        !mainWindow.webContents.isLoading() &&
        !mainWindow.webContents.isCrashed()
      ) {
        e.preventDefault();
        showAndFocusMainWindow();
        mainWindow.webContents.send('window:close-requested');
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
          { label: '显示主窗口', click: () => showAndFocusMainWindow() },
          { type: 'separator' },
          {
            label: '退出软件',
            click: () => {
              isQuitting = true;
              app.quit();
            },
          },
        ]),
      );
      tray.on('double-click', () => showAndFocusMainWindow());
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
ipcMain.on('window:confirm-tray', () => mainWindow?.hide());
ipcMain.on('window:confirm-quit', () => {
  isQuitting = true;
  app.quit();
});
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

// Strictly validate downloaded update installer lives inside userData/workbench-data/updates/ before launching
function resolveSafeUpdateExe(rawPath: string): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const updatesRoot = path.resolve(app.getPath('userData'), 'workbench-data', 'updates');
  const resolved = path.resolve(rawPath);
  if (!resolved.startsWith(updatesRoot + path.sep)) return null;
  if (!resolved.toLowerCase().endsWith('.exe')) return null;
  if (!fs.existsSync(resolved)) return null;
  return resolved;
}

ipcMain.handle('app:launch-installer', async (_e, filePath: string) => {
  const safePath = resolveSafeUpdateExe(filePath);
  if (!safePath) return { ok: false, error: '无效的更新包路径' };
  try {
    const child = spawn(safePath, [], { detached: true, stdio: 'ignore' });
    child.unref();
    isQuitting = true;
    setTimeout(() => app.quit(), 300);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('app:reveal-update', async (_e, filePath: string) => {
  const safePath = resolveSafeUpdateExe(filePath);
  if (!safePath) return { ok: false };
  shell.showItemInFolder(safePath);
  return { ok: true };
});

if (gotSingleInstanceLock) {
  app.whenReady().then(async () => {
    const { port, ok, stderr } = await startEmbeddedServer();
    if (!ok) {
      cleanupBeforeQuit();
      dialog.showErrorBox(
        'Langbai ComfyUI Workbench 启动失败',
        `内置后端服务未能在端口 ${port} 启动。\n\n${stderr.slice(0, 1000) || '请检查端口占用或防病毒拦截。'}`,
      );
      app.quit();
      return;
    }
    createWindow(port);
  });
}

app.on('before-quit', () => {
  isQuitting = true;
  cleanupBeforeQuit();
});

app.on('will-quit', () => {
  cleanupBeforeQuit();
});

app.on('window-all-closed', () => {
  cleanupBeforeQuit();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
