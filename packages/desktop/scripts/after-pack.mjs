import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function findRceditExe() {
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const cacheRoot = path.join(localAppData, 'electron-builder', 'Cache', 'winCodeSign');
    if (fs.existsSync(cacheRoot)) {
      const preferred = path.join(cacheRoot, 'winCodeSign-2.6.0', 'rcedit-x64.exe');
      if (fs.existsSync(preferred)) return preferred;
      for (const entry of fs.readdirSync(cacheRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const candidate = path.join(cacheRoot, entry.name, 'rcedit-x64.exe');
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

export default async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const rcedit = findRceditExe();
  if (!rcedit) {
    console.warn('[afterPack] rcedit-x64.exe not found in electron-builder cache; skipping exe icon patch.');
    return;
  }

  const productName = context.packager.appInfo.productName;
  const version = context.packager.appInfo.version;
  const exePath = path.join(context.appOutDir, `${productName}.exe`);
  const iconPath = path.resolve(context.packager.projectDir, 'assets', 'icon.ico');

  if (!fs.existsSync(exePath) || !fs.existsSync(iconPath)) {
    console.warn('[afterPack] Missing exe or icon.ico:', { exePath, iconPath });
    return;
  }

  execFileSync(
    rcedit,
    [
      exePath,
      '--set-icon',
      iconPath,
      '--set-version-string',
      'ProductName',
      productName,
      '--set-version-string',
      'FileDescription',
      productName,
      '--set-version-string',
      'CompanyName',
      'Langbai',
      '--set-file-version',
      version,
      '--set-product-version',
      version,
    ],
    { stdio: 'inherit' },
  );
  console.log(`[afterPack] Embedded Furina icon.ico & metadata (v${version}) into ${path.basename(exePath)}`);
}
