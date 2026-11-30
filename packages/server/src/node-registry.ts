import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { nodeHttpGet } from './aitag-client.js';

const execFileAsync = promisify(execFile);

export interface ResolvedNodePack {
  classType: string;
  repoUrl?: string;
  packTitle?: string;
}

// Fast built-in lookup for the most common ComfyUI custom node packs
const BUILTIN_NODE_MAP: Array<{ match: RegExp; repoUrl: string; packTitle: string }> = [
  { match: /^(FaceDetailer|DetailerForEach|UltralyticsDetectorProvider|SAMLoader|Impact|BBOX_DETECTOR|SEGS)/i, repoUrl: 'https://github.com/ltdrdata/ComfyUI-Impact-Pack', packTitle: 'ComfyUI-Impact-Pack' },
  { match: /^(VHS_|VideoCombine)/i, repoUrl: 'https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite', packTitle: 'ComfyUI-VideoHelperSuite' },
  { match: /^(IPAdapter)/i, repoUrl: 'https://github.com/cubiq/ComfyUI_IPAdapter_plus', packTitle: 'ComfyUI_IPAdapter_plus' },
  { match: /^(UnetLoaderGGUF|CLIPLoaderGGUF|DualCLIPLoaderGGUF)/i, repoUrl: 'https://github.com/city96/ComfyUI-GGUF', packTitle: 'ComfyUI-GGUF' },
  { match: /^(Power Lora Loader|Fast Groups|RGThree|Any Switch \(rgthree\))/i, repoUrl: 'https://github.com/rgthree/rgthree-comfy', packTitle: 'rgthree-comfy' },
  { match: /^(KJNodes|GetNode|SetNode|ImageResizeKJ|ColorMatch)/i, repoUrl: 'https://github.com/kijai/ComfyUI-KJNodes', packTitle: 'ComfyUI-KJNodes' },
  { match: /^(WanVideo)/i, repoUrl: 'https://github.com/kijai/ComfyUI-WanVideoWrapper', packTitle: 'ComfyUI-WanVideoWrapper' },
  { match: /^(DWPreprocessor|AIO_Preprocessor|CannyEdgePreprocessor|LineArtPreprocessor|DepthAnything)/i, repoUrl: 'https://github.com/Fannovel16/comfyui_controlnet_aux', packTitle: 'comfyui_controlnet_aux' },
  { match: /^(Florence2)/i, repoUrl: 'https://github.com/kijai/ComfyUI-Florence2', packTitle: 'ComfyUI-Florence2' },
  { match: /^(easy )/i, repoUrl: 'https://github.com/yolain/ComfyUI-Easy-Use', packTitle: 'ComfyUI-Easy-Use' },
  { match: /^(UltimateSDUpscale)/i, repoUrl: 'https://github.com/ssitu/ComfyUI_UltimateSDUpscale', packTitle: 'ComfyUI_UltimateSDUpscale' },
  { match: /^(BiRefNet)/i, repoUrl: 'https://github.com/viperyl/ComfyUI-BiRefNet', packTitle: 'ComfyUI-BiRefNet' },
  { match: /^(LayerStyle|LayerUtility|LayerMask)/i, repoUrl: 'https://github.com/chflame163/ComfyUI_LayerStyle', packTitle: 'ComfyUI_LayerStyle' },
];

type ManagerNodeMap = Record<string, [string[], { title_aux?: string }]>;

let cachedManagerMap: { loadedAt: number; lookup: Map<string, { repoUrl: string; packTitle: string }> } | null = null;

async function loadComfyManagerNodeMap(dataDir: string, useCnMirror: boolean): Promise<Map<string, { repoUrl: string; packTitle: string }>> {
  if (cachedManagerMap && Date.now() - cachedManagerMap.loadedAt < 24 * 60 * 60_000) {
    return cachedManagerMap.lookup;
  }

  const cacheFile = path.join(dataDir, 'comfy-manager-node-map.json');
  const buildIndex = (raw: ManagerNodeMap) => {
    const lookup = new Map<string, { repoUrl: string; packTitle: string }>();
    for (const [repoUrl, entry] of Object.entries(raw)) {
      if (!Array.isArray(entry) || !Array.isArray(entry[0])) continue;
      const packTitle = entry[1]?.title_aux || repoUrl.split('/').pop() || repoUrl;
      for (const nodeClass of entry[0]) {
        if (typeof nodeClass === 'string' && !lookup.has(nodeClass)) {
          lookup.set(nodeClass, { repoUrl, packTitle });
        }
      }
    }
    return lookup;
  };

  // Try disk cache if fresh (< 7 days)
  try {
    if (fs.existsSync(cacheFile)) {
      const stat = fs.statSync(cacheFile);
      if (Date.now() - stat.mtimeMs < 7 * 24 * 60 * 60_000) {
        const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as ManagerNodeMap;
        const lookup = buildIndex(parsed);
        cachedManagerMap = { loadedAt: Date.now(), lookup };
        return lookup;
      }
    }
  } catch {
    // fall through to network fetch
  }

  const rawUrl = 'https://raw.githubusercontent.com/ltdrdata/ComfyUI-Manager/main/extension-node-map.json';
  const urls = useCnMirror ? [`https://ghfast.top/${rawUrl}`, rawUrl] : [rawUrl];

  for (const url of urls) {
    try {
      const res = await nodeHttpGet(url, { Accept: 'application/json', 'User-Agent': 'Langbai-ComfyUI-Workbench' }, 8_000);
      if (res.status >= 200 && res.status < 300) {
        const text = res.body.toString('utf-8');
        const parsed = JSON.parse(text) as ManagerNodeMap;
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(cacheFile, text, 'utf-8');
        const lookup = buildIndex(parsed);
        cachedManagerMap = { loadedAt: Date.now(), lookup };
        return lookup;
      }
    } catch {
      // try next mirror
    }
  }

  return new Map();
}

export async function resolveMissingNodePacks(
  classTypes: string[],
  dataDir: string,
  useCnMirror = true,
): Promise<Map<string, { repoUrl?: string; packTitle?: string }>> {
  const result = new Map<string, { repoUrl?: string; packTitle?: string }>();
  if (classTypes.length === 0) return result;

  const unresolved: string[] = [];
  for (const ct of classTypes) {
    const builtin = BUILTIN_NODE_MAP.find((b) => b.match.test(ct));
    if (builtin) {
      result.set(ct, { repoUrl: builtin.repoUrl, packTitle: builtin.packTitle });
    } else {
      unresolved.push(ct);
    }
  }

  if (unresolved.length > 0) {
    const managerMap = await loadComfyManagerNodeMap(dataDir, useCnMirror);
    for (const ct of unresolved) {
      const hit = managerMap.get(ct);
      if (hit) result.set(ct, hit);
    }
  }

  return result;
}

export function findLocalCustomNodesDir(candidateBasePaths: string[]): { customNodesDir: string; pythonExe?: string } | null {
  for (const raw of candidateBasePaths) {
    if (!raw?.trim()) continue;
    const bp = path.resolve(raw.trim());
    const checks = [
      bp,
      path.join(bp, 'ComfyUI'),
    ];
    for (const comfyRoot of checks) {
      const cnDir = path.join(comfyRoot, 'custom_nodes');
      if (fs.existsSync(cnDir) && fs.statSync(cnDir).isDirectory()) {
        // Locate nearby python executable (Aki v3 / venv / python_embeded)
        const pyCandidates = [
          path.join(bp, 'python', 'python.exe'),
          path.join(bp, 'python_embeded', 'python.exe'),
          path.join(comfyRoot, 'venv', 'Scripts', 'python.exe'),
          path.join(comfyRoot, '.venv', 'Scripts', 'python.exe'),
        ];
        const pythonExe = pyCandidates.find((p) => fs.existsSync(p));
        return { customNodesDir: cnDir, pythonExe };
      }
    }
  }
  return null;
}

export async function installCustomNodePack(options: {
  repoUrl: string;
  customNodesDir: string;
  pythonExe?: string;
  useCnMirror?: boolean;
  gitMirrorPrefix?: string;
}): Promise<{ ok: boolean; targetDir: string; message: string }> {
  const cleanUrl = options.repoUrl.trim().replace(/\/+$/, '');
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(?:\.git)?$/i.test(cleanUrl)) {
    throw new Error('仅支持安装来自 GitHub 的 ComfyUI 插件仓库');
  }
  const repoName = cleanUrl.split('/').pop()!.replace(/\.git$/i, '');
  const targetDir = path.join(options.customNodesDir, repoName);

  const mirrorPrefix = (options.gitMirrorPrefix || 'https://ghfast.top/').trim();
  const cloneUrl = options.useCnMirror && mirrorPrefix ? `${mirrorPrefix}${cleanUrl}` : cleanUrl;

  if (fs.existsSync(targetDir)) {
    try {
      await execFileAsync('git', ['-C', targetDir, 'pull', '--ff-only'], { timeout: 60_000 });
    } catch {
      // already exists; keep going
    }
  } else {
    try {
      await execFileAsync('git', ['clone', '--depth', '1', cloneUrl, targetDir], { timeout: 120_000 });
    } catch {
      if (cloneUrl !== cleanUrl) {
        await execFileAsync('git', ['clone', '--depth', '1', cleanUrl, targetDir], { timeout: 120_000 });
      } else {
        throw new Error(`克隆插件仓库失败：${cleanUrl}`);
      }
    }
  }

  const reqFile = path.join(targetDir, 'requirements.txt');
  let pipMsg = '';
  if (fs.existsSync(reqFile) && options.pythonExe) {
    try {
      const pipArgs = ['-m', 'pip', 'install', '-r', reqFile];
      if (options.useCnMirror) {
        pipArgs.push('-i', 'https://pypi.tuna.tsinghua.edu.cn/simple');
      }
      await execFileAsync(options.pythonExe, pipArgs, { timeout: 180_000 });
      pipMsg = '（已自动安装 requirements.txt 依赖）';
    } catch {
      pipMsg = '（仓库已克隆，但自动安装 Python 依赖失败，请重启 ComfyUI 让其自动补全）';
    }
  }

  return {
    ok: true,
    targetDir,
    message: `已安装插件 ${repoName}${pipMsg}，重启 ComfyUI 后生效。`,
  };
}
