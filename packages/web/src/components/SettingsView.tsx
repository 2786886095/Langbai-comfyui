import React, { useEffect, useRef, useState } from 'react';
import {
  Palette,
  Volume2,
  Keyboard,
  Sliders,
  Sparkles,
  RotateCcw,
  Sun,
  Moon,
  Check,
  Upload,
  Trash2,
  BookOpen,
  Download,
  Loader2,
  FileDown,
  Languages,
  Image as ImageIcon,
  Copy,
} from 'lucide-react';
import type { KernelSettings } from '@langbai/core';
import {
  loadSoundConfig,
  playCompletionChime,
  saveSoundConfig,
  type SoundConfig,
  type SoundPreset,
} from '../lib/completion-sound';
import {
  clearCustomTagPack,
  getCustomTagPack,
  importCustomTagPackFromText,
} from '../lib/tag-dictionary';
import { api } from '../lib/api';

export type UiFontScale = 'sm' | 'md' | 'lg' | 'xl';
export type UiFontWeight = '400' | '500' | '600';
export type UiFontFamily = 'noto' | 'system' | 'rounded' | 'custom';
export type UiDensity = 'comfortable' | 'compact';

interface Props {
  theme: 'dark' | 'light';
  onSetTheme: (theme: 'dark' | 'light') => void;
  fontScale: UiFontScale;
  onSetFontScale: (scale: UiFontScale) => void;
  fontWeight: UiFontWeight;
  onSetFontWeight: (weight: UiFontWeight) => void;
  fontFamily: UiFontFamily;
  onSetFontFamily: (family: UiFontFamily) => void;
  customFontUrl: string;
  onSelectCustomFont: (url: string, name: string) => void;
  density: UiDensity;
  onSetDensity: (density: UiDensity) => void;
  animationsEnabled: boolean;
  onSetAnimationsEnabled: (enabled: boolean) => void;
  soundEnabled: boolean;
  onSetSoundEnabled: (enabled: boolean) => void;
  kernelSettings?: KernelSettings;
  onSaveKernelSettings: (patch: Partial<KernelSettings>) => Promise<void>;
  onResetLayout: () => void;
  onNotify?: (msg: string) => void;
}

const FONT_SCALE_OPTIONS: Array<{ id: UiFontScale; label: string; desc: string }> = [
  { id: 'sm', label: '紧凑', desc: '95%' },
  { id: 'md', label: '标准', desc: '105%' },
  { id: 'lg', label: '大号 (推荐)', desc: '115%' },
  { id: 'xl', label: '超大', desc: '125%' },
];

const FONT_WEIGHT_OPTIONS: Array<{ id: UiFontWeight; label: string }> = [
  { id: '400', label: '常规 (400)' },
  { id: '500', label: '舒适偏粗 (500)' },
  { id: '600', label: '清晰加粗 (600)' },
];

const FONT_FAMILY_OPTIONS: Array<{ id: UiFontFamily; label: string }> = [
  { id: 'noto', label: '思源黑体 (推荐)' },
  { id: 'system', label: '系统微软雅黑' },
  { id: 'rounded', label: '苹方 / 柔和黑体' },
];

const SOUND_PRESET_OPTIONS: Array<{ id: SoundPreset; label: string }> = [
  { id: 'chime', label: '轻柔双音' },
  { id: 'crystal', label: '清脆风铃' },
  { id: 'soft-bell', label: '柔和铃声' },
  { id: 'retro', label: '像素提示' },
  { id: 'custom', label: '自定义音频' },
];

const TAG_LANG_LABELS: Record<'zh-CN' | 'zh-TW' | 'ja-JP' | 'ko-KR', string> = {
  'zh-CN': '简体中文 (51万条)',
  'zh-TW': '繁體中文 (51万条)',
  'ja-JP': '日本語 (51万条)',
  'ko-KR': '한국어 (51万条)',
};

export const SettingsView: React.FC<Props> = ({
  theme,
  onSetTheme,
  fontScale,
  onSetFontScale,
  fontWeight,
  onSetFontWeight,
  fontFamily,
  onSetFontFamily,
  customFontUrl,
  onSelectCustomFont,
  density,
  onSetDensity,
  animationsEnabled,
  onSetAnimationsEnabled,
  soundEnabled,
  onSetSoundEnabled,
  kernelSettings,
  onSaveKernelSettings,
  onResetLayout,
  onNotify,
}) => {
  const [useCnMirror, setUseCnMirror] = useState(kernelSettings?.useCnMirror ?? true);
  const [vramMode, setVramMode] = useState<KernelSettings['vramMode']>(kernelSettings?.vramMode || 'auto');
  const [savingMirror, setSavingMirror] = useState(false);
  const [customTagCount, setCustomTagCount] = useState(() => getCustomTagPack().length);
  const fileRef = useRef<HTMLInputElement>(null);
  const audioFileRef = useRef<HTMLInputElement>(null);
  const fontFileRef = useRef<HTMLInputElement>(null);
  const [customFonts, setCustomFonts] = useState<Array<{ filename: string; name: string; url: string; sizeBytes: number }>>([]);
  const [uploadingFont, setUploadingFont] = useState(false);

  const refreshCustomFonts = async () => {
    try {
      const r = await api.listCustomFonts();
      setCustomFonts(r.fonts);
    } catch {
      // ignore
    }
  };

  // G4 Sound config
  const [soundCfg, setSoundCfg] = useState<SoundConfig>(() => ({ ...loadSoundConfig(), enabled: soundEnabled }));

  // A1 Offline 510k Tag Pack status
  const [tagPackStatus, setTagPackStatus] = useState<Awaited<ReturnType<typeof api.getTagPackStatus>> | null>(null);
  const [chosenPackLang, setChosenPackLang] = useState<'zh-CN' | 'zh-TW' | 'ja-JP' | 'ko-KR'>('zh-CN');

  // A6 Translate settings (localStorage)
  const [transProvider, setTransProvider] = useState<'google' | 'openai'>(() =>
    (localStorage.getItem('langbai.translate.provider') as 'google' | 'openai') || 'google',
  );
  const [transBaseUrl, setTransBaseUrl] = useState(() => localStorage.getItem('langbai.translate.baseUrl') || '');
  const [transApiKey, setTransApiKey] = useState(() => localStorage.getItem('langbai.translate.apiKey') || '');
  const [transModel, setTransModel] = useState(() => localStorage.getItem('langbai.translate.model') || 'gpt-4o-mini');

  // C3 Gallery cache
  const [galleryCache, setGalleryCache] = useState<{ fileCount: number; totalBytes: number }>({ fileCount: 0, totalBytes: 0 });

  // Network proxy, output dir & close window behavior
  const [proxyUrl, setProxyUrl] = useState('');
  const [outputDir, setOutputDir] = useState('');
  const [filenamePrefix, setFilenamePrefix] = useState('Langbai');
  const [closeAction, setCloseAction] = useState<'ask' | 'tray' | 'quit'>('ask');
  const [gelbooruUserId, setGelbooruUserId] = useState('');
  const [gelbooruApiKey, setGelbooruApiKey] = useState('');

  // G8 Diagnostics
  const [diagText, setDiagText] = useState<string>('');
  const [loadingDiag, setLoadingDiag] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'appearance' | 'tags' | 'audio' | 'network' | 'update' | 'diagnostics'>('appearance');

  // In-app GitHub Release Updater state
  const [appVersion, setAppVersion] = useState('1.0.1');
  const [isPortableApp, setIsPortableApp] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<Awaited<ReturnType<typeof api.checkAppUpdate>> | null>(null);
  const [updateDl, setUpdateDl] = useState<Awaited<ReturnType<typeof api.downloadAppUpdate>>>({
    status: 'idle',
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    speedMbps: 0,
  });
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateErr, setUpdateErr] = useState<string | null>(null);

  const refreshTagPack = async () => {
    try {
      const st = await api.getTagPackStatus();
      setTagPackStatus(st);
      if (st.active) setChosenPackLang(st.active);
    } catch {
      // ignore
    }
  };

  const refreshGalleryCache = async () => {
    try {
      setGalleryCache(await api.getGalleryCache());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshTagPack();
    void refreshGalleryCache();
    void refreshCustomFonts();
    void api.getAppConfig().then((r) => {
      const net = r.appConfig?.network;
      if (net) {
        setProxyUrl(net.proxyUrl || '');
        setOutputDir(net.outputDir || '');
        setFilenamePrefix(net.filenamePrefix || 'Langbai');
        setCloseAction(net.closeAction || 'ask');
        setGelbooruUserId(net.gelbooruUserId || '');
        setGelbooruApiKey(net.gelbooruApiKey || '');
      }
    }).catch(() => {});
    void api.getAppUpdateStatus().then((st) => {
      setAppVersion(st.currentVersion);
      setIsPortableApp(st.isPortable);
      if (st.info) setUpdateInfo({ ...st.info, download: st.download });
      if (st.download) setUpdateDl(st.download);
    }).catch(() => {});

    const onUpdateProgress = (e: Event) => {
      const detail = (e as CustomEvent<typeof updateDl>).detail;
      if (detail) setUpdateDl(detail);
    };
    window.addEventListener('langbai:update-progress', onUpdateProgress);
    return () => window.removeEventListener('langbai:update-progress', onUpdateProgress);
  }, []);

  useEffect(() => {
    if (!tagPackStatus?.download.active) return;
    const timer = setInterval(() => {
      void refreshTagPack();
    }, 1000);
    return () => clearInterval(timer);
  }, [tagPackStatus?.download.active]);

  const updateSound = (patch: Partial<SoundConfig>) => {
    const next = { ...soundCfg, ...patch };
    setSoundCfg(next);
    saveSoundConfig(next);
    if (patch.enabled !== undefined) onSetSoundEnabled(patch.enabled);
  };

  const handleUploadAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      onNotify?.('音频文件请小于 1.5MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      updateSound({ preset: 'custom', customAudioDataUrl: dataUrl, customAudioName: file.name });
      playCompletionChime({ preset: 'custom', customAudioDataUrl: dataUrl }, true);
      onNotify?.(`已载入自定义提示音：${file.name}`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveNetwork = async () => {
    setSavingMirror(true);
    try {
      await onSaveKernelSettings({ useCnMirror, vramMode });
      await api.updateAppConfig({
        network: {
          proxyUrl: proxyUrl.trim(),
          outputDir: outputDir.trim(),
          filenamePrefix: filenamePrefix.trim() || 'Langbai',
          closeAction,
          gelbooruUserId: gelbooruUserId.trim(),
          gelbooruApiKey: gelbooruApiKey.trim(),
        },
      });
      const desktop = (window as unknown as { langbaiDesktop?: { setCloseAction?: (a: string) => void } }).langbaiDesktop;
      desktop?.setCloseAction?.(closeAction);
      onNotify?.('已保存代理、输出目录、镜像与显存参数');
    } finally {
      setSavingMirror(false);
    }
  };

  const handleSaveTranslate = () => {
    localStorage.setItem('langbai.translate.provider', transProvider);
    localStorage.setItem('langbai.translate.baseUrl', transBaseUrl.trim());
    localStorage.setItem('langbai.translate.apiKey', transApiKey.trim());
    localStorage.setItem('langbai.translate.model', transModel.trim() || 'gpt-4o-mini');
    onNotify?.('翻译配置已保存');
  };

  const handleImportTags = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const count = importCustomTagPackFromText(file.name, text);
      setCustomTagCount(count);
      onNotify?.(count > 0 ? `成功导入 ${count.toLocaleString()} 条自定义词库` : '未识别到有效词条（支持 CSV 或 JSON）');
    } catch {
      onNotify?.('词库文件读取失败');
    } finally {
      e.target.value = '';
    }
  };

  const handleDownloadTagPack = async () => {
    try {
      await api.downloadTagPack(chosenPackLang);
      onNotify?.(`已开始下载 ${TAG_LANG_LABELS[chosenPackLang]} 离线词库，支持断点续传`);
      await refreshTagPack();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '词库下载启动失败');
    }
  };

  const handleActivateTagPack = async () => {
    try {
      const st = await api.activateTagPack(chosenPackLang);
      setTagPackStatus(st as typeof tagPackStatus);
      onNotify?.(`已启用离线词库：${TAG_LANG_LABELS[chosenPackLang]}`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '词库切换失败');
    }
  };

  const handleLoadDiagnostics = async () => {
    setLoadingDiag(true);
    try {
      const data = await api.getDiagnostics();
      setDiagText(JSON.stringify(data, null, 2));
    } catch {
      onNotify?.('获取诊断报告失败');
    } finally {
      setLoadingDiag(false);
    }
  };

  const handleExportDiagnostics = async () => {
    const data = await api.getDiagnostics();
    const json = JSON.stringify(data, null, 2);
    setDiagText(json);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `langbai-comfyui-diagnostics-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.('诊断日志已导出为 JSON');
  };

  const isChosenInstalled = tagPackStatus?.installed.includes(chosenPackLang) ?? false;
  const isChosenShared = tagPackStatus?.sharedFromNovelAi.includes(chosenPackLang) ?? false;

  const SETTINGS_TABS = [
    { id: 'appearance', label: '外观与字体', icon: Palette },
    { id: 'tags', label: '词库与翻译', icon: BookOpen },
    { id: 'audio', label: '音频与提示', icon: Volume2 },
    { id: 'network', label: '网络与内核', icon: Sliders },
    { id: 'update', label: '软件更新', icon: Download },
    { id: 'diagnostics', label: '诊断与快捷键', icon: Keyboard },
  ] as const;

  return (
    <div className="h-full flex bg-canvas overflow-hidden">
      {/* Left Settings Category Rail */}
      <aside className="w-48 border-r border-border-subtle bg-panel p-3 flex flex-col gap-1 shrink-0">
        <div className="px-2.5 py-2 mb-1">
          <h1 className="text-sm font-bold text-ink-primary">软件设置</h1>
          <p className="text-[11px] text-ink-muted mt-0.5">按功能分类管理</p>
        </div>
        {SETTINGS_TABS.map((t) => {
          const Icon = t.icon;
          const active = settingsTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSettingsTab(t.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                active
                  ? 'bg-accent/15 text-accent border border-accent/30'
                  : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </aside>

      {/* Right Settings Content Area */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
      <div className="max-w-3xl mx-auto space-y-5">

        {/* G2: 外观、字体与交互动画 */}
        {settingsTab === 'appearance' && (
        <section className="rounded-xl bg-panel border border-border-subtle p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
            <Palette className="w-4 h-4 text-accent" />
            <span>外观、字体排版与动效</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-medium text-ink-secondary">界面主题</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { onSetTheme('dark'); onNotify?.('已切换为深色护眼主题'); }}
                  className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-all ${
                    theme === 'dark' ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-subtle border-border-subtle text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  深色护眼
                </button>
                <button
                  type="button"
                  onClick={() => { onSetTheme('light'); onNotify?.('已切换为浅色画廊主题'); }}
                  className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-all ${
                    theme === 'light' ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-subtle border-border-subtle text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  浅色画廊
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-ink-secondary">界面密度 & 动效</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { onSetDensity(density === 'comfortable' ? 'compact' : 'comfortable'); onNotify?.(density === 'comfortable' ? '已切换为紧凑密度' : '已切换为标准密度'); }}
                  className="px-3 py-2 rounded-lg border border-border-subtle bg-surface-subtle hover:bg-surface-hover text-xs font-medium text-ink-primary transition-all"
                >
                  密度：{density === 'comfortable' ? '标准舒展' : '紧凑高效'}
                </button>
                <button
                  type="button"
                  onClick={() => { onSetAnimationsEnabled(!animationsEnabled); onNotify?.(!animationsEnabled ? '已开启流畅弹簧动效' : '已切换为精简动效'); }}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-all ${
                    animationsEnabled ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-subtle border-border-subtle text-ink-secondary'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {animationsEnabled ? '流畅动效' : '精简动效'}
                </button>
              </div>
            </div>

            <div className="space-y-2 md:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-ink-secondary">字体族与自定义导入字体</label>
                <div className="flex items-center gap-2">
                  <input
                    ref={fontFileRef}
                    type="file"
                    accept=".ttf,.otf,.woff2,.woff"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setUploadingFont(true);
                      try {
                        const uploaded = await api.uploadCustomFont(file);
                        await refreshCustomFonts();
                        onSelectCustomFont(uploaded.url, uploaded.name);
                        onNotify?.(`已导入并启用自定义字体：${uploaded.name}`);
                      } catch (err) {
                        onNotify?.(err instanceof Error ? err.message : '字体导入失败');
                      } finally {
                        setUploadingFont(false);
                        e.target.value = '';
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingFont}
                    onClick={() => fontFileRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent/15 hover:bg-accent/25 border border-accent/30 text-accent text-xs font-medium"
                  >
                    <Upload className="w-3 h-3" />
                    {uploadingFont ? '导入中...' : '导入本地字体 (.ttf/.otf/.woff2)'}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {FONT_FAMILY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => { onSetFontFamily(opt.id); onNotify?.(`字体族已切换为 ${opt.label}`); }}
                    className={`px-2.5 py-2 rounded-lg border text-xs font-medium transition-all ${
                      fontFamily === opt.id ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-subtle border-border-subtle text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {customFonts.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {customFonts.map((f) => {
                    const active = fontFamily === 'custom' && customFontUrl === f.url;
                    return (
                      <div
                        key={f.filename}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs ${
                          active ? 'bg-accent/15 border-accent text-accent font-medium' : 'bg-surface-subtle border-border-subtle text-ink-secondary'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => { onSelectCustomFont(f.url, f.name); onNotify?.(`已切换为自定义字体：${f.name}`); }}
                          className="hover:text-ink-primary"
                        >
                          {f.name} ({(f.sizeBytes / 1024 / 1024).toFixed(1)}MB)
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteCustomFont(f.filename);
                            await refreshCustomFonts();
                            if (active) onSetFontFamily('noto');
                            onNotify?.(`已删除字体：${f.name}`);
                          }}
                          className="hover:text-rose-500"
                          title="删除字体"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-ink-secondary">全局字号缩放</label>
              <div className="grid grid-cols-4 gap-1.5">
                {FONT_SCALE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => { onSetFontScale(opt.id); onNotify?.(`全局字号已调整为 ${opt.label} (${opt.desc})`); }}
                    className={`px-2 py-2 rounded-lg border text-xs font-medium transition-all ${
                      fontScale === opt.id ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-subtle border-border-subtle text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    {opt.desc}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-ink-secondary">界面字体粗细</label>
              <div className="grid grid-cols-3 gap-1.5">
                {FONT_WEIGHT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => { onSetFontWeight(opt.id); onNotify?.(`界面字重已调整为 ${opt.label}`); }}
                    className={`px-2 py-2 rounded-lg border text-xs font-medium transition-all ${
                      fontWeight === opt.id ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-subtle border-border-subtle text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-surface-subtle border border-border-subtle px-4 py-3 text-xs text-ink-secondary flex flex-wrap items-center justify-between gap-2">
            <span>
              排版预览：当前正文字体清晰饱满，适合长时间查看 <span className="font-mono text-ink-primary">ComfyUI</span> 参数与中文标签。
            </span>
            <span className="text-[11px] font-mono text-accent">
              {FONT_FAMILY_OPTIONS.find((f) => f.id === fontFamily)?.label ?? '自定义导入字体'} · {FONT_SCALE_OPTIONS.find((o) => o.id === fontScale)?.desc} · Weight {fontWeight}
            </span>
          </div>
        </section>
        )}

        {/* A1: 离线多语 Danbooru 大词库 + 自定义 CSV/JSON 导入 */}
        {settingsTab === 'tags' && (
        <section className="rounded-xl bg-panel border border-border-subtle p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
              <BookOpen className="w-4 h-4 text-accent" />
              <span>离线多语 Danbooru 大词库（510,583 条）</span>
            </div>
            {tagPackStatus?.active ? (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-medium">
                已启用：{TAG_LANG_LABELS[tagPackStatus.active]}
              </span>
            ) : (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 font-medium">
                未安装离线词库
              </span>
            )}
          </div>

          <p className="text-xs text-ink-muted leading-relaxed">
            支持一键下载并校验完整的 51 万条多语 Danbooru SQLite 离线词库（支持断点续传）；如果本机已安装过 NovelAI 工作台，会自动复用其词库无需重复下载。
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={chosenPackLang}
              onChange={(e) => setChosenPackLang(e.target.value as 'zh-CN' | 'zh-TW' | 'ja-JP' | 'ko-KR')}
              className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary focus:outline-none focus:border-accent"
            >
              {(Object.keys(TAG_LANG_LABELS) as Array<'zh-CN' | 'zh-TW' | 'ja-JP' | 'ko-KR'>).map((lang) => (
                <option key={lang} value={lang}>
                  {TAG_LANG_LABELS[lang]}
                  {tagPackStatus?.installed.includes(lang) ? '（已就绪）' : ''}
                </option>
              ))}
            </select>

            {isChosenInstalled ? (
              <button
                type="button"
                onClick={handleActivateTagPack}
                className="px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium"
              >
                {tagPackStatus?.active === chosenPackLang ? '当前已启用' : '切换启用此词库'}
              </button>
            ) : (
              <button
                type="button"
                disabled={tagPackStatus?.download.active}
                onClick={handleDownloadTagPack}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-medium"
              >
                {tagPackStatus?.download.active ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                {tagPackStatus?.download.active ? `下载中 ${tagPackStatus.download.progress}%` : '下载并启用 (~44 MB)'}
              </button>
            )}

            {isChosenShared && (
              <span className="text-[11px] text-emerald-500">已自动复用本机 NovelAI 工作台词库</span>
            )}
          </div>

          {tagPackStatus?.download.active && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-ink-muted font-mono">
                <span>
                  阶段：{tagPackStatus.download.phase === 'downloading' ? '下载中' : tagPackStatus.download.phase === 'verifying' ? 'SHA-256 校验中' : '解压中'}
                </span>
                <span>
                  {(tagPackStatus.download.receivedBytes / 1024 / 1024).toFixed(1)} / {(tagPackStatus.download.totalBytes / 1024 / 1024).toFixed(1)} MB ({tagPackStatus.download.progress}%)
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-surface-subtle overflow-hidden">
                <div className="h-full bg-accent transition-all duration-300" style={{ width: `${tagPackStatus.download.progress}%` }} />
              </div>
            </div>
          )}

          {tagPackStatus?.download.phase === 'error' && tagPackStatus.download.error && (
            <div className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
              {tagPackStatus.download.error}（已保留断点进度，再次点击下载可续传）
            </div>
          )}

          <div className="pt-2 border-t border-border-subtle flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-ink-muted">
              额外自定义 CSV / JSON 词库：{customTagCount > 0 ? `已导入 ${customTagCount.toLocaleString()} 条` : '未导入'}
            </span>
            <div className="flex items-center gap-2">
              <input ref={fileRef} type="file" accept=".csv,.txt,.json" className="hidden" onChange={handleImportTags} />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs font-medium text-ink-primary"
              >
                <Upload className="w-3.5 h-3.5" />
                导入 CSV / JSON
              </button>
              {customTagCount > 0 && (
                <button
                  type="button"
                  onClick={() => { clearCustomTagPack(); setCustomTagCount(0); onNotify?.('已清空自定义词库'); }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface-subtle hover:bg-rose-500/15 hover:text-rose-500 border border-border-subtle text-xs text-ink-secondary"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  清空
                </button>
              )}
            </div>
          </div>
        </section>
        )}

        {/* G4: 完成提示音进阶设置 */}
        {settingsTab === 'audio' && (
        <section className="rounded-xl bg-panel border border-border-subtle p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
              <Volume2 className="w-4 h-4 text-emerald-500" />
              <span>生成完成提示音</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => { playCompletionChime(soundCfg, true); onNotify?.('已播放当前提示音'); }}
                className="px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary"
              >
                试听
              </button>
              <button
                type="button"
                onClick={() => { updateSound({ enabled: !soundCfg.enabled }); onNotify?.(!soundCfg.enabled ? '已开启完成提示音' : '已静音'); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  soundCfg.enabled ? 'bg-accent text-white' : 'bg-surface-subtle border border-border-subtle text-ink-muted'
                }`}
              >
                {soundCfg.enabled ? '已开启' : '已关闭'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            {SOUND_PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  if (opt.id === 'custom' && !soundCfg.customAudioDataUrl) {
                    audioFileRef.current?.click();
                    return;
                  }
                  updateSound({ preset: opt.id });
                  playCompletionChime({ ...soundCfg, preset: opt.id }, true);
                }}
                className={`px-2 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                  soundCfg.preset === opt.id ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-subtle border-border-subtle text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex items-center gap-3 flex-1 min-w-[200px]">
              <span className="text-xs text-ink-secondary shrink-0">音量 {Math.round(soundCfg.volume * 100)}%</span>
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={soundCfg.volume}
                onChange={(e) => updateSound({ volume: Number(e.target.value) })}
                className="flex-1 accent-accent"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={soundCfg.backgroundOnly}
                onChange={(e) => updateSound({ backgroundOnly: e.target.checked })}
                className="rounded border-border-subtle"
              />
              仅窗口在后台时播放
            </label>

            <input ref={audioFileRef} type="file" accept="audio/*" className="hidden" onChange={handleUploadAudio} />
            <button
              type="button"
              onClick={() => audioFileRef.current?.click()}
              className="px-2.5 py-1 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary"
            >
              {soundCfg.customAudioName ? `更换音频 (${soundCfg.customAudioName})` : '上传自定义音频'}
            </button>
          </div>

          <div className="pt-3 border-t border-border-subtle space-y-2">
            <label className="text-xs font-medium text-ink-secondary">点击关闭窗口按钮 (×) 行为</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'ask', label: '每次询问' },
                { id: 'tray', label: '最小化到托盘' },
                { id: 'quit', label: '直接退出软件' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={async () => {
                    const next = opt.id as 'ask' | 'tray' | 'quit';
                    setCloseAction(next);
                    await api.updateAppConfig({ network: { closeAction: next } });
                    const desktop = (window as unknown as { langbaiDesktop?: { setCloseAction?: (a: string) => void } }).langbaiDesktop;
                    desktop?.setCloseAction?.(next);
                    onNotify?.(`关闭窗口行为已设为：${opt.label}`);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                    closeAction === opt.id ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-subtle border-border-subtle text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>
        )}

        {/* A6: 提示词翻译设置 */}
        {settingsTab === 'tags' && (
        <section className="rounded-xl bg-panel border border-border-subtle p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
              <Languages className="w-4 h-4 text-accent" />
              <span>提示词翻译引擎</span>
            </div>
            <button
              type="button"
              onClick={handleSaveTranslate}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium"
            >
              <Check className="w-3.5 h-3.5" />
              保存翻译配置
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTransProvider('google')}
              className={`px-3 py-2 rounded-lg border text-xs font-medium ${
                transProvider === 'google' ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-subtle border-border-subtle text-ink-secondary'
              }`}
            >
              Google 翻译（免配置）
            </button>
            <button
              type="button"
              onClick={() => setTransProvider('openai')}
              className={`px-3 py-2 rounded-lg border text-xs font-medium ${
                transProvider === 'openai' ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-subtle border-border-subtle text-ink-secondary'
              }`}
            >
              自定义 OpenAI 兼容模型 API
            </button>
          </div>

          {transProvider === 'openai' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1">
              <input
                value={transBaseUrl}
                onChange={(e) => setTransBaseUrl(e.target.value)}
                placeholder="Base URL (如 https://api.openai.com/v1)"
                className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary font-mono"
              />
              <input
                type="password"
                value={transApiKey}
                onChange={(e) => setTransApiKey(e.target.value)}
                placeholder="API Key"
                className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary font-mono"
              />
              <input
                value={transModel}
                onChange={(e) => setTransModel(e.target.value)}
                placeholder="模型名 (如 gpt-4o-mini)"
                className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary font-mono"
              />
            </div>
          )}
        </section>
        )}

        {/* 网络镜像、画廊缓存与本机启动参数 */}
        {settingsTab === 'network' && (
        <section className="rounded-xl bg-panel border border-border-subtle p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
              <Sliders className="w-4 h-4 text-amber-500" />
              <span>网络镜像、显存参数与画廊缓存</span>
            </div>
            <button
              type="button"
              disabled={savingMirror}
              onClick={handleSaveNetwork}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-medium"
            >
              <Check className="w-3.5 h-3.5" />
              {savingMirror ? '保存中...' : '保存参数'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">国内镜像加速 (HF-Mirror / 清华 PyPI)</label>
              <button
                type="button"
                onClick={() => setUseCnMirror((v) => !v)}
                className={`w-full px-3 py-2 rounded-lg border text-xs font-medium text-left transition-all ${
                  useCnMirror ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-subtle border-border-subtle text-ink-secondary'
                }`}
              >
                {useCnMirror ? '已开启国内镜像加速 (hf-mirror.com)' : '已关闭（使用官方直连源）'}
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">默认显存优化模式</label>
              <select
                value={vramMode}
                onChange={(e) => setVramMode(e.target.value as KernelSettings['vramMode'])}
                className="w-full px-3 py-2 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary focus:outline-none focus:border-accent"
              >
                <option value="auto">自动 (Default)</option>
                <option value="highvram">高显存常驻 (--highvram)</option>
                <option value="normalvram">标准显存 (--normalvram)</option>
                <option value="medvram">中显存优化 (--medvram)</option>
                <option value="lowvram">低显存省内存 (--lowvram)</option>
              </select>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-ink-secondary">
                  HTTP 代理地址（用于在线画廊 Gelbooru / TAGs·V4.5 与 HuggingFace 下载）
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    const r = await api.getSystemProxy();
                    if (r.proxyUrl) {
                      setProxyUrl(r.proxyUrl);
                      onNotify?.(`已读取 Windows 系统代理：${r.proxyUrl}（请点击保存参数生效）`);
                    } else {
                      onNotify?.('未检测到已配置的 Windows 系统代理');
                    }
                  }}
                  className="text-[11px] text-accent hover:underline"
                >
                  一键读取 Windows 系统代理
                </button>
              </div>
              <input
                value={proxyUrl}
                onChange={(e) => setProxyUrl(e.target.value)}
                placeholder="留空为直连，例如 http://127.0.0.1:7890"
                className="w-full px-3 py-2 rounded-lg bg-surface-subtle border border-border-subtle text-xs font-mono text-ink-primary focus:outline-none focus:border-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">自定义成品输出目录（可选）</label>
              <div className="flex gap-1.5">
                <input
                  value={outputDir}
                  onChange={(e) => setOutputDir(e.target.value)}
                  placeholder="留空则使用 ComfyUI 默认 output"
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-surface-subtle border border-border-subtle text-xs font-mono text-ink-primary"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const desktop = (window as unknown as { langbaiDesktop?: { selectDirectory?: () => Promise<string | null> } }).langbaiDesktop;
                    const picked = await desktop?.selectDirectory?.();
                    if (picked) setOutputDir(picked);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary shrink-0"
                >
                  选择
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">默认文件名前缀</label>
              <input
                value={filenamePrefix}
                onChange={(e) => setFilenamePrefix(e.target.value)}
                placeholder="Langbai"
                className="w-full px-3 py-2 rounded-lg bg-surface-subtle border border-border-subtle text-xs font-mono text-ink-primary"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">Gelbooru User ID（可选，解决公共限流）</label>
              <input
                value={gelbooruUserId}
                onChange={(e) => setGelbooruUserId(e.target.value)}
                placeholder="留空使用内置公共凭证"
                className="w-full px-3 py-2 rounded-lg bg-surface-subtle border border-border-subtle text-xs font-mono text-ink-primary"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">Gelbooru API Key（可选）</label>
              <input
                type="password"
                value={gelbooruApiKey}
                onChange={(e) => setGelbooruApiKey(e.target.value)}
                placeholder="在 gelbooru.com Account → Options 获取"
                className="w-full px-3 py-2 rounded-lg bg-surface-subtle border border-border-subtle text-xs font-mono text-ink-primary"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-border-subtle flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-ink-secondary">
              <ImageIcon className="w-3.5 h-3.5 text-ink-muted" />
              <span>
                在线画廊本地图片缓存：{galleryCache.fileCount} 张（{(galleryCache.totalBytes / 1024 / 1024).toFixed(2)} MB）
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const r = await api.clearGalleryCache();
                await refreshGalleryCache();
                onNotify?.(`已清理 ${r.removedFiles} 张画廊缓存图片`);
              }}
              className="px-2.5 py-1 rounded-lg bg-surface-subtle hover:bg-rose-500/15 hover:text-rose-500 border border-border-subtle text-xs text-ink-secondary"
            >
              清理画廊缓存
            </button>
          </div>
        </section>
        )}

        {/* 软件更新 (GitHub Release) */}
        {settingsTab === 'update' && (
        <section className="rounded-xl bg-panel border border-border-subtle p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                <Download className="w-4 h-4 text-accent" />
                <span>软件更新 (GitHub Release)</span>
                <span className="px-2 py-0.5 rounded bg-surface-subtle border border-border-subtle font-mono text-[11px] text-ink-secondary">
                  v{appVersion} · {isPortableApp ? '便携版' : '安装版'}
                </span>
              </div>
              <p className="text-xs text-ink-muted mt-1">
                从官方仓库 2786886095/Langbai-comfyui 检查并一键下载最新版安装包
              </p>
            </div>
            <button
              type="button"
              disabled={checkingUpdate}
              onClick={async () => {
                setCheckingUpdate(true);
                setUpdateErr(null);
                try {
                  const res = await api.checkAppUpdate();
                  setUpdateInfo(res);
                  setUpdateDl(res.download);
                  onNotify?.(
                    res.hasUpdate
                      ? `发现新版本 v${res.latestVersion}！`
                      : `当前已是最新版本 (v${res.currentVersion})`,
                  );
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err);
                  setUpdateErr(msg);
                  onNotify?.(`检查更新失败：${msg}`);
                } finally {
                  setCheckingUpdate(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium disabled:opacity-60"
            >
              {checkingUpdate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
              {checkingUpdate ? '正在检查...' : '检查 GitHub 最新版'}
            </button>
          </div>

          {updateErr && (
            <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-500">
              {updateErr}
            </div>
          )}

          {updateInfo && (
            <div className="rounded-xl bg-surface-subtle/70 border border-border-subtle p-4 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-ink-primary">
                    {updateInfo.hasUpdate
                      ? `有新版本可用：v${updateInfo.currentVersion} → v${updateInfo.latestVersion}`
                      : `已是最新版本：v${updateInfo.latestVersion}`}
                  </span>
                  {updateInfo.assetSize > 0 && (
                    <span className="text-[11px] font-mono text-ink-muted">
                      ({(updateInfo.assetSize / 1024 / 1024).toFixed(1)} MB)
                    </span>
                  )}
                </div>
                <a
                  href={updateInfo.releaseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-accent hover:underline"
                >
                  在 GitHub 查看 Release →
                </a>
              </div>

              {updateInfo.releaseNotes && (
                <pre className="max-h-44 overflow-auto whitespace-pre-wrap rounded-lg bg-panel border border-border-subtle p-3 text-xs text-ink-secondary leading-relaxed">
                  {updateInfo.releaseNotes}
                </pre>
              )}

              {updateDl.status === 'downloading' && (
                <div className="space-y-1.5">
                  <div className="h-2 rounded-full bg-panel overflow-hidden border border-border-subtle">
                    <div
                      className="h-full bg-accent transition-all duration-300"
                      style={{ width: `${Math.min(100, updateDl.progress)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-ink-muted">
                    <span>
                      正在下载 {updateDl.assetName} · {updateDl.progress.toFixed(1)}% ({updateDl.speedMbps} MB/s)
                    </span>
                    <button
                      type="button"
                      onClick={() => void api.cancelAppUpdate()}
                      className="text-rose-500 hover:underline"
                    >
                      取消下载
                    </button>
                  </div>
                </div>
              )}

              {updateDl.status === 'error' && updateDl.error && (
                <div className="text-xs text-rose-500">下载失败：{updateDl.error}</div>
              )}

              <div className="flex items-center gap-2 flex-wrap">
                {updateInfo.downloadUrl && updateDl.status !== 'downloading' && updateDl.status !== 'ready' && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const st = await api.downloadAppUpdate({
                          downloadUrl: updateInfo.downloadUrl,
                          assetName: updateInfo.assetName,
                        });
                        setUpdateDl(st);
                        onNotify?.('已开始后台下载最新安装包');
                      } catch (err) {
                        onNotify?.(err instanceof Error ? err.message : '启动下载失败');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {updateInfo.hasUpdate ? `一键下载 v${updateInfo.latestVersion}` : `重新下载 v${updateInfo.latestVersion}`}
                  </button>
                )}

                {updateDl.status === 'ready' && updateDl.filePath && (
                  <>
                    <button
                      type="button"
                      onClick={async () => {
                        const desktop = (
                          window as unknown as {
                            langbaiDesktop?: {
                              launchUpdateInstaller?: (p: string) => Promise<{ ok: boolean; error?: string }>;
                            };
                          }
                        ).langbaiDesktop;
                        if (desktop?.launchUpdateInstaller) {
                          const r = await desktop.launchUpdateInstaller(updateDl.filePath!);
                          if (!r.ok) onNotify?.(r.error || '启动安装器失败');
                        } else {
                          onNotify?.(`更新包已下载至：${updateDl.filePath}`);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {isPortableApp ? '立即启动新版并退出当前窗口' : '立即安装更新并重启'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const desktop = (
                          window as unknown as {
                            langbaiDesktop?: { revealUpdateFile?: (p: string) => Promise<{ ok: boolean }> };
                          }
                        ).langbaiDesktop;
                        await desktop?.revealUpdateFile?.(updateDl.filePath!);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-panel hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary"
                    >
                      打开下载目录
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </section>
        )}

        {/* G8: 系统诊断日志与快捷键 */}
        {settingsTab === 'diagnostics' && (
        <section className="rounded-xl bg-panel border border-border-subtle p-5 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
              <Keyboard className="w-4 h-4 text-accent" />
              <span>诊断报告、快捷键与布局重置</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loadingDiag}
                onClick={handleLoadDiagnostics}
                className="px-2.5 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary"
              >
                {loadingDiag ? '采集中...' : '查看诊断信息'}
              </button>
              <button
                type="button"
                onClick={handleExportDiagnostics}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-primary"
              >
                <FileDown className="w-3.5 h-3.5" />
                导出诊断 JSON
              </button>
              <button
                type="button"
                onClick={() => { onResetLayout(); onNotify?.('已恢复默认三栏布局与设置'); }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                恢复默认布局
              </button>
            </div>
          </div>

          {diagText && (
            <div className="relative">
              <pre className="max-h-48 overflow-auto p-3 rounded-lg bg-surface-subtle border border-border-subtle text-[11px] font-mono text-ink-secondary">
                {diagText}
              </pre>
              <button
                type="button"
                onClick={() => { navigator.clipboard.writeText(diagText); onNotify?.('诊断信息已复制'); }}
                className="absolute top-2 right-2 p-1.5 rounded bg-panel border border-border-subtle text-ink-muted hover:text-ink-primary"
                title="复制诊断信息"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
            {[
              ['立即运行当前工作流', 'Ctrl + Enter'],
              ['打开全局快捷指令面板', 'Ctrl + K'],
              ['调节提示词中选中词条权重', 'Ctrl + ↑ / ↓'],
              ['画布独立看图左右翻页', '← / →'],
            ].map(([desc, key]) => (
              <div key={desc} className="flex items-center justify-between px-3 py-2 rounded-lg bg-surface-subtle border border-border-subtle/70">
                <span className="text-ink-secondary">{desc}</span>
                <kbd className="px-2 py-0.5 rounded bg-panel border border-border-subtle font-mono text-[11px] text-ink-primary">{key}</kbd>
              </div>
            ))}
          </div>
        </section>
        )}
      </div>
      </div>
    </div>
  );
};
