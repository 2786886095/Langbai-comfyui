import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createRequire } from 'node:module';

interface SqliteStatementLike {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
}

interface SqliteDbLike {
  prepare(sql: string): SqliteStatementLike;
  close(): void;
}

type DatabaseSyncCtor = new (path: string, options?: { readOnly?: boolean }) => SqliteDbLike;

let cachedDatabaseSync: DatabaseSyncCtor | null | undefined;
function getDatabaseSyncCtor(): DatabaseSyncCtor | null {
  if (cachedDatabaseSync !== undefined) return cachedDatabaseSync;
  try {
    const req = createRequire(typeof __filename === 'string' ? __filename : import.meta.url);
    const mod = req('node:sqlite') as { DatabaseSync?: DatabaseSyncCtor };
    cachedDatabaseSync = mod?.DatabaseSync ?? null;
  } catch {
    cachedDatabaseSync = null;
  }
  return cachedDatabaseSync;
}

export type TagPackLanguage = 'zh-CN' | 'zh-TW' | 'ja-JP' | 'ko-KR';

export interface TagPackMeta {
  file: string;
  size: number;
  sha256: string;
  databaseSize: number;
  databaseSha256: string;
  count: number;
}

export const TAG_PACK_UPDATED_AT = '2026-11-26';

export const TAG_PACK_MANIFEST: Record<TagPackLanguage, TagPackMeta> = {
  'zh-CN': {
    file: 'tags-2026-11-26-zh-CN.sqlite.gz',
    size: 45896393,
    sha256: '7e51e263d887245592b13c1ad0199c7643b0684787b3f722b2a390204e9d4111',
    databaseSize: 100081664,
    databaseSha256: 'cd308ce9a626b9407ea256737fb80e95d8806e63015bdd716f6638d56bf932f1',
    count: 510583,
  },
  'zh-TW': {
    file: 'tags-2026-11-26-zh-TW.sqlite.gz',
    size: 45942871,
    sha256: '74f1a192e7f85849b420c37635f08eaab31686404fc581436b22a65e4b21cf0c',
    databaseSize: 100102144,
    databaseSha256: '534feda9894e7888085a0ea24001280eb2b6a97ccb3d3f3df562b6596777451b',
    count: 510583,
  },
  'ja-JP': {
    file: 'tags-2026-11-26-ja-JP.sqlite.gz',
    size: 46942130,
    sha256: '3c1af7b45fee9552028793bc98fba1eab4f1ef24cb58e0c250e49598ecb76f72',
    databaseSize: 112701440,
    databaseSha256: '17b385ebb562200108e6cee9b749105288ed5701191abc90dcf29177f9dbffd6',
    count: 510583,
  },
  'ko-KR': {
    file: 'tags-2026-11-26-ko-KR.sqlite.gz',
    size: 45603473,
    sha256: '6bb24b72622a49ae32d03cb81332c374b187c68e938206e23507565fa1ab27cb',
    databaseSize: 107147264,
    databaseSha256: '9267c2047d44a5a78ba83014ffab66fedf69553ab17ce6e1a396aea4bb284ff8',
    count: 510583,
  },
};

export interface TagRow {
  tag: string;
  translated: string;
  category: number;
  count: number;
}

export interface TagPackDownloadState {
  active: boolean;
  language: TagPackLanguage | null;
  phase: 'idle' | 'downloading' | 'verifying' | 'extracting' | 'done' | 'error';
  receivedBytes: number;
  totalBytes: number;
  progress: number;
  error?: string;
}

export interface TagPackStatus {
  active: TagPackLanguage | null;
  installed: TagPackLanguage[];
  sharedFromNovelAi: TagPackLanguage[];
  updatedAt: string;
  totalCount: number;
  manifest: Record<TagPackLanguage, { count: number; size: number; file: string }>;
  download: TagPackDownloadState;
}

function foldKey(input: string): string {
  return input.normalize('NFKC').toLowerCase().replaceAll('_', ' ').trim().replace(/\s+/g, ' ');
}

export class TagPackManager {
  private readonly dir: string;
  private readonly novelAiSharedDir: string;
  private readonly selectionFile: string;
  private activeLang: TagPackLanguage | null = null;
  private openDb: { file: string; db: SqliteDbLike } | null = null;
  private downloadState: TagPackDownloadState = {
    active: false,
    language: null,
    phase: 'idle',
    receivedBytes: 0,
    totalBytes: 0,
    progress: 0,
  };

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'multilingual-tags');
    this.selectionFile = path.join(this.dir, 'active.json');
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    this.novelAiSharedDir = path.join(appData, 'novelai-image-desktop', 'resources', 'multilingual-tags');
    fs.mkdirSync(this.dir, { recursive: true });
    this.loadSelection();
  }

  private loadSelection(): void {
    try {
      if (fs.existsSync(this.selectionFile)) {
        const val = JSON.parse(fs.readFileSync(this.selectionFile, 'utf-8')) as TagPackLanguage;
        if (val in TAG_PACK_MANIFEST && this.resolvePackFile(val)) {
          this.activeLang = val;
          return;
        }
      }
    } catch {
      // ignore
    }
    // Auto-select zh-CN if available locally or shared from novelai-image-desktop
    for (const lang of ['zh-CN', 'zh-TW', 'ja-JP', 'ko-KR'] as TagPackLanguage[]) {
      if (this.resolvePackFile(lang)) {
        this.activeLang = lang;
        break;
      }
    }
  }

  private saveSelection(lang: TagPackLanguage | null): void {
    this.activeLang = lang;
    try {
      fs.writeFileSync(this.selectionFile, JSON.stringify(lang), 'utf-8');
    } catch {
      // ignore
    }
  }

  private dbFilename(lang: TagPackLanguage): string {
    return TAG_PACK_MANIFEST[lang].file.replace(/\.gz$/, '');
  }

  private resolvePackFile(lang: TagPackLanguage): { file: string; shared: boolean } | null {
    const filename = this.dbFilename(lang);
    const localPath = path.join(this.dir, filename);
    if (fs.existsSync(localPath) && fs.statSync(localPath).size > 1_000_000) {
      return { file: localPath, shared: false };
    }
    const sharedPath = path.join(this.novelAiSharedDir, filename);
    if (fs.existsSync(sharedPath) && fs.statSync(sharedPath).size > 1_000_000) {
      return { file: sharedPath, shared: true };
    }
    // Also check any legacy tags-*-<lang>.sqlite in novelai shared dir
    try {
      if (fs.existsSync(this.novelAiSharedDir)) {
        const files = fs.readdirSync(this.novelAiSharedDir)
          .filter((f) => f.endsWith(`-${lang}.sqlite`))
          .sort()
          .reverse();
        if (files[0]) {
          const p = path.join(this.novelAiSharedDir, files[0]);
          if (fs.statSync(p).size > 1_000_000) return { file: p, shared: true };
        }
      }
    } catch {
      // ignore
    }
    return null;
  }

  private getDb(lang: TagPackLanguage): SqliteDbLike | null {
    const DatabaseSync = getDatabaseSyncCtor();
    if (!DatabaseSync) return null;
    const resolved = this.resolvePackFile(lang);
    if (!resolved) return null;
    if (this.openDb && this.openDb.file === resolved.file) return this.openDb.db;
    this.closeDb();
    try {
      const db = new DatabaseSync(resolved.file, { readOnly: true });
      this.openDb = { file: resolved.file, db };
      return db;
    } catch {
      return null;
    }
  }

  private closeDb(): void {
    if (this.openDb) {
      try {
        this.openDb.db.close();
      } catch {
        // ignore
      }
      this.openDb = null;
    }
  }

  getStatus(): TagPackStatus {
    const installed: TagPackLanguage[] = [];
    const sharedFromNovelAi: TagPackLanguage[] = [];
    for (const lang of Object.keys(TAG_PACK_MANIFEST) as TagPackLanguage[]) {
      const r = this.resolvePackFile(lang);
      if (r) {
        installed.push(lang);
        if (r.shared) sharedFromNovelAi.push(lang);
      }
    }
    if (this.activeLang && !installed.includes(this.activeLang)) {
      this.activeLang = installed[0] ?? null;
    }
    const manifest = Object.fromEntries(
      (Object.entries(TAG_PACK_MANIFEST) as [TagPackLanguage, TagPackMeta][]).map(([k, v]) => [
        k,
        { count: v.count, size: v.size, file: v.file },
      ]),
    ) as TagPackStatus['manifest'];

    return {
      active: this.activeLang,
      installed,
      sharedFromNovelAi,
      updatedAt: TAG_PACK_UPDATED_AT,
      totalCount: this.activeLang ? TAG_PACK_MANIFEST[this.activeLang].count : 0,
      manifest,
      download: { ...this.downloadState },
    };
  }

  activate(lang: TagPackLanguage): TagPackStatus {
    if (!(lang in TAG_PACK_MANIFEST)) throw new Error('不支持的词库语言');
    const r = this.resolvePackFile(lang);
    if (!r) throw new Error(`尚未安装 ${lang} 离线词库，请先下载`);
    this.saveSelection(lang);
    return this.getStatus();
  }

  async downloadAndInstall(lang: TagPackLanguage): Promise<TagPackStatus> {
    if (!(lang in TAG_PACK_MANIFEST)) throw new Error('不支持的词库语言');
    if (this.downloadState.active) throw new Error('已有词库正在下载中');

    const meta = TAG_PACK_MANIFEST[lang];
    const url = `https://github.com/2786886095/novelai-image-desktop/releases/download/tag-packs-${TAG_PACK_UPDATED_AT}/${meta.file}`;
    const partPath = path.join(this.dir, `${meta.file}.part`);
    const tmpDbPath = path.join(this.dir, `${meta.file}.tmp.sqlite`);
    const finalDbPath = path.join(this.dir, this.dbFilename(lang));

    this.downloadState = {
      active: true,
      language: lang,
      phase: 'downloading',
      receivedBytes: 0,
      totalBytes: meta.size,
      progress: 0,
    };

    try {
      let offset = 0;
      if (fs.existsSync(partPath)) {
        offset = fs.statSync(partPath).size;
        if (offset > meta.size) {
          await fsp.unlink(partPath);
          offset = 0;
        }
      }
      this.downloadState.receivedBytes = offset;
      this.downloadState.progress = Math.round((offset / meta.size) * 85);

      if (offset < meta.size) {
        const makeRequest = async (rangeOffset: number) => {
          const headers: Record<string, string> = {
            Accept: 'application/octet-stream',
            'User-Agent': 'Langbai-ComfyUI-Workbench/1.0',
          };
          if (rangeOffset > 0) headers.Range = `bytes=${rangeOffset}-`;
          return fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(600_000) });
        };

        let res = await makeRequest(offset);
        if (res.status === 416 && offset > 0) {
          await fsp.unlink(partPath).catch(() => {});
          offset = 0;
          this.downloadState.receivedBytes = 0;
          this.downloadState.progress = 0;
          res = await makeRequest(0);
        }
        if (!res.ok && res.status !== 206) {
          throw new Error(`下载失败: HTTP ${res.status}`);
        }
        const isPartial = res.status === 206;
        if (!isPartial && offset > 0) {
          offset = 0;
        }
        if (!res.body) throw new Error('响应流为空');

        const writeStream = fs.createWriteStream(partPath, { flags: isPartial && offset > 0 ? 'a' : 'w' });
        let received = offset;
        const { Readable, Transform } = await import('node:stream');
        const progressTransform = new Transform({
          transform: (chunk: Buffer, _enc, cb) => {
            received += chunk.byteLength;
            this.downloadState.receivedBytes = received;
            this.downloadState.progress = Math.min(85, Math.round((received / meta.size) * 85));
            cb(null, chunk);
          },
        });
        await pipeline(
          Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream),
          progressTransform,
          writeStream,
        );
      }

      // Verify SHA-256
      this.downloadState.phase = 'verifying';
      this.downloadState.progress = 88;
      const hash = createHash('sha256');
      for await (const chunk of fs.createReadStream(partPath)) {
        hash.update(chunk as Buffer);
      }
      if (hash.digest('hex') !== meta.sha256) {
        await fsp.unlink(partPath).catch(() => {});
        throw new Error('词库校验和不一致，已清理损坏缓存，请重试');
      }

      // Gunzip to tmpDbPath
      this.downloadState.phase = 'extracting';
      this.downloadState.progress = 93;
      await pipeline(
        fs.createReadStream(partPath),
        createGunzip(),
        fs.createWriteStream(tmpDbPath),
      );

      // Swap in
      this.closeDb();
      await fsp.rename(tmpDbPath, finalDbPath);
      await fsp.unlink(partPath).catch(() => {});
      this.saveSelection(lang);

      this.downloadState = {
        active: false,
        language: lang,
        phase: 'done',
        receivedBytes: meta.size,
        totalBytes: meta.size,
        progress: 100,
      };
      return this.getStatus();
    } catch (err) {
      await fsp.unlink(tmpDbPath).catch(() => {});
      this.downloadState = {
        active: false,
        language: lang,
        phase: 'error',
        receivedBytes: this.downloadState.receivedBytes,
        totalBytes: meta.size,
        progress: this.downloadState.progress,
        error: err instanceof Error ? err.message : String(err),
      };
      throw err;
    }
  }

  search(query: string, limit = 24, category?: number): TagRow[] {
    if (!this.activeLang) return [];
    const db = this.getDb(this.activeLang);
    if (!db) return [];
    const q = foldKey(query);
    if (!q) return [];
    const cap = Math.max(1, Math.min(80, limit));
    const upper = `${q}\uffff`;
    const hasCat = typeof category === 'number' && Number.isInteger(category) && category >= 0;
    const catSql = hasCat ? ' AND category = ?' : '';

    try {
      const results = new Map<string, TagRow>();
      const pushRows = (rows: unknown[]) => {
        for (const r of rows as TagRow[]) {
          if (!results.has(r.tag)) results.set(r.tag, r);
          if (results.size >= cap) break;
        }
      };

      // 1. Exact key or translated_key
      const exactStmt = db.prepare(
        `SELECT tag, translated, category, count FROM terms WHERE (key = ? OR translated_key = ?)${catSql} ORDER BY count DESC LIMIT ?`,
      );
      pushRows(hasCat ? exactStmt.all(q, q, category, cap) : exactStmt.all(q, q, cap));

      // 2. Prefix match on key
      if (results.size < cap) {
        const prefixStmt = db.prepare(
          `SELECT tag, translated, category, count FROM terms WHERE key >= ? AND key < ?${catSql} ORDER BY count DESC LIMIT ?`,
        );
        pushRows(hasCat ? prefixStmt.all(q, upper, category, cap) : prefixStmt.all(q, upper, cap));
      }

      // 3. Prefix match on translated_key
      if (results.size < cap) {
        const transStmt = db.prepare(
          `SELECT tag, translated, category, count FROM terms WHERE translated_key >= ? AND translated_key < ?${catSql} ORDER BY count DESC LIMIT ?`,
        );
        pushRows(hasCat ? transStmt.all(q, upper, category, cap) : transStmt.all(q, upper, cap));
      }

      // 4. Contains fallback if still short
      if (results.size < Math.min(8, cap) && q.length >= 2) {
        const like = `%${q}%`;
        const likeStmt = db.prepare(
          `SELECT tag, translated, category, count FROM terms WHERE (key LIKE ? OR translated_key LIKE ?)${catSql} ORDER BY count DESC LIMIT ?`,
        );
        pushRows(hasCat ? likeStmt.all(like, like, category, cap) : likeStmt.all(like, like, cap));
      }

      return Array.from(results.values()).slice(0, cap);
    } catch {
      return [];
    }
  }

  browse(options: {
    category?: number;
    query?: string;
    page?: number;
    pageSize?: number;
    sort?: 'popular' | 'alphabetical';
  }): { rows: TagRow[]; total: number; page: number; pageSize: number } {
    const page = Math.max(1, options.page ?? 1);
    const pageSize = Math.max(12, Math.min(60, options.pageSize ?? 24));
    if (!this.activeLang) return { rows: [], total: 0, page, pageSize };
    const db = this.getDb(this.activeLang);
    if (!db) return { rows: [], total: 0, page, pageSize };

    const q = options.query ? foldKey(options.query) : '';
    if (q) {
      const matched = this.search(q, pageSize * 3, options.category);
      const start = (page - 1) * pageSize;
      return {
        rows: matched.slice(start, start + pageSize),
        total: matched.length,
        page,
        pageSize,
      };
    }

    const hasCat = typeof options.category === 'number' && Number.isInteger(options.category) && options.category >= 0;
    const orderBy = options.sort === 'alphabetical' ? 'key ASC, count DESC' : 'count DESC, tag ASC';
    const offset = (page - 1) * pageSize;

    try {
      const where = hasCat ? 'WHERE category = ?' : '';
      const countRow = (hasCat
        ? db.prepare(`SELECT COUNT(*) AS c FROM terms ${where}`).get(options.category!)
        : db.prepare(`SELECT COUNT(*) AS c FROM terms`).get()) as { c: number } | undefined;
      const total = countRow?.c ?? 0;

      const stmt = db.prepare(`SELECT tag, translated, category, count FROM terms ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`);
      const rows = (hasCat
        ? stmt.all(options.category!, pageSize, offset)
        : stmt.all(pageSize, offset)) as unknown as TagRow[];
      return { rows, total, page, pageSize };
    } catch {
      return { rows: [], total: 0, page, pageSize };
    }
  }
}

export { Readable };
