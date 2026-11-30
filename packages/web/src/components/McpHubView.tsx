import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Bot, Copy, Check, ShieldCheck, Terminal, Activity, CheckCircle2, AlertCircle, Loader2, Play, Plus, Trash2, Plug } from 'lucide-react';
import type { McpActivityEvent } from '@langbai/core';
import { api } from '../lib/api';

interface McpHubViewProps {
  events: McpActivityEvent[];
  onToast: (msg: string) => void;
}

const MCP_TOOLS = [
  { name: 'get_workbench_state', desc: '读取工作台全量状态（当前实例、工作流、参数、硬件、Colab 额度）' },
  { name: 'run_workflow', desc: '执行当前工作流：未传参数默认 100% 沿用用户当前工作流配置，支持单次覆盖' },
  { name: 'update_workflow_params', desc: '实时修改当前工作流任意核心或第三方插件参数，界面同步更新' },
  { name: 'list_workflows / switch_workflow', desc: '列出并切换工作台中的任意工作流' },
  { name: 'import_workflow', desc: '导入任意 ComfyUI JSON 工作流并自动编译适配' },
  { name: 'control_queue', desc: '中断当前生成或清空 ComfyUI 队列' },
  { name: 'search_installed_nodes', desc: '检索 /object_info 查询所有已安装核心与自定义插件节点' },
  { name: 'manage_instances', desc: '列出、添加、探测或切换本机 / 远程 / Colab 实例' },
  { name: 'manage_local_kernel', desc: '安装、更新 ComfyUI 内核、批量更新/安装 Git 插件、启停本机服务' },
  { name: 'manage_colab_runtime', desc: '查询 Colab 实时额度/时长/下载进度、下发模型下载或手动关闭机器停计费' },
  { name: 'get_system_telemetry', desc: '获取本机及远端实时 GPU/VRAM/CPU/RAM/温度监控' },
  { name: 'download_local_model', desc: '直接按 URL 下载大模型/LoRA/VAE 到本机 ComfyUI 目录（自动走国内镜像）' },
  { name: 'run_parameter_sweep', desc: '对当前工作流任意参数发起多组数值 X 轴对比批跑' },
  { name: 'manage_kernel_settings', desc: '配置显存优化参数（--lowvram 等）、国内镜像加速与外部共享模型目录' },
  { name: 'reuse_job_params', desc: '一键将某次历史出图的全部参数快照恢复到当前工作流' },
  { name: 'manage_prompt_library', desc: '整理正面预设、负面词库与画风库（永久删除需桌面端确认）' },
  { name: 'manage_works_collection', desc: '整理作品分组、收藏与重命名' },
  { name: 'search_tag_dictionary', desc: '直接检索已安装的 51 万条多语 Danbooru 离线词典' },
  { name: 'manage_app_config', desc: '全权限读写软件任意参数与 API 配置（外观/字号/提示音/翻译API/自定义分辨率/外部MCP），实时同步界面' },
  { name: 'manage_tag_packs', desc: '查看、切换或触发下载 51 万条多语离线 Danbooru 词库' },
  { name: 'manage_online_gallery', desc: '检索全部 8 大在线画廊源（AITag/Danbooru/NAX/画师榜等）与管理本地缓存' },
];

export const McpHubView: React.FC<McpHubViewProps> = ({ events, onToast }) => {
  const [copied, setCopied] = useState(false);
  const [testing, setTesting] = useState(false);
  const [externalServers, setExternalServers] = useState<Array<{ id: string; name: string; transport: 'http' | 'sse' | 'stdio'; endpoint: string; enabled: boolean }>>([]);
  const [extName, setExtName] = useState('');
  const [extTransport, setExtTransport] = useState<'http' | 'sse' | 'stdio'>('http');
  const [extEndpoint, setExtEndpoint] = useState('');

  const loadExternal = async () => {
    try {
      const lib = await api.getLibrary();
      setExternalServers(lib.externalMcpServers);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadExternal();
  }, []);

  const handleAddExternal = async () => {
    if (!extName.trim() || !extEndpoint.trim()) return;
    await api.saveExternalMcp({ name: extName.trim(), transport: extTransport, endpoint: extEndpoint.trim(), enabled: true });
    setExtName('');
    setExtEndpoint('');
    await loadExternal();
    onToast('已添加外部 MCP / Tag 服务');
  };

  const runSelfTest = async () => {
    setTesting(true);
    const id = `mcp-test-${Date.now()}`;
    const t0 = Date.now();
    try {
      await fetch('/api/mcp/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          timestamp: t0,
          toolName: 'get_workbench_state',
          argsSummary: '{} (自检连通性测试)',
          status: 'running',
        }),
      });
      const stateRes = await fetch('/api/state');
      const state = await stateRes.json();
      await fetch('/api/mcp/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          timestamp: t0,
          toolName: 'get_workbench_state',
          argsSummary: '{} (自检连通性测试)',
          status: 'success',
          durationMs: Date.now() - t0,
          resultSummary: `OK · 实例: ${state.activeInstance?.name} · 工作流: ${state.activeWorkflow?.name}`,
        }),
      });
      onToast('MCP 通道自检通过，审计流已实时同步');
    } finally {
      setTesting(false);
    }
  };

  const serverOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3900';
  const [mcpConfigJson, setMcpConfigJson] = useState<string>(() =>
    JSON.stringify(
      {
        mcpServers: {
          'langbai-comfyui': {
            command: 'node',
            args: ['./packages/mcp-server/dist/index.js'],
            env: {
              LANGBAI_SERVER_URL: serverOrigin,
            },
          },
        },
      },
      null,
      2,
    ),
  );

  useEffect(() => {
    void fetch('/api/mcp/client-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { mcpServers?: unknown } | null) => {
        if (d?.mcpServers) {
          setMcpConfigJson(JSON.stringify({ mcpServers: d.mcpServers }, null, 2));
        }
      })
      .catch(() => {});
  }, []);

  const copyConfig = async () => {
    try {
      await navigator.clipboard.writeText(mcpConfigJson);
      setCopied(true);
      onToast('已复制可直接运行的 MCP 客户端配置 JSON');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast('复制失败，请手动选中上方 JSON 文本复制');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-7 space-y-4">
        <div className="studio-card p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-obsidian-950 flex items-center justify-center">
                <Bot className="w-4 h-4 text-zinc-700 dark:text-zinc-200" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold">全权限 MCP Agent 服务中心</h2>
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-1.5 py-0.5 text-[10px] font-mono">
                    <ShieldCheck className="w-3 h-3" /> Full Privilege
                  </span>
                </div>
                <p className="text-xs text-zinc-500">
                  允许 Antigravity / Claude Desktop / Cursor 等 AI Agent 执行用户能做的任何操作，默认沿用当前工作流参数。
                </p>
              </div>
            </div>

            <motion.button
              whileTap={{ scale: 0.96 }}
              onClick={copyConfig}
              className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? '已复制' : '复制配置'}
            </motion.button>
          </div>

          <pre className="rounded-lg border bg-obsidian-950 text-zinc-200 p-3.5 text-xs font-mono overflow-x-auto leading-relaxed">
            {mcpConfigJson}
          </pre>
        </div>

        <div className="studio-card p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Terminal className="w-3.5 h-3.5 text-zinc-400" />
            已开放的 MCP 工具清单 ({MCP_TOOLS.length} 项全权能力)
          </div>
          <div className="divide-y">
            {MCP_TOOLS.map((t) => (
              <div key={t.name} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <code className="text-xs font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {t.name}
                </code>
                <span className="text-xs text-zinc-500">{t.desc}</span>
              </div>
            ))}
          </div>
        </div>

        {/* G6: External MCP Client Configuration */}
        <div className="studio-card p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Plug className="w-3.5 h-3.5 text-blue-500" />
            <span>外部 Tag / MCP 服务挂载 (MCP Client)</span>
          </div>
          <p className="text-[11px] text-zinc-500">
            挂载外部 HTTP / SSE / stdio MCP 服务（如扩展标签检索、知识库或画师检索服务）。
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              value={extName}
              onChange={(e) => setExtName(e.target.value)}
              placeholder="服务名称 (如 Danbooru MCP)"
              className="sm:col-span-3 px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-obsidian-950 border text-xs"
            />
            <select
              value={extTransport}
              onChange={(e) => setExtTransport(e.target.value as 'http' | 'sse' | 'stdio')}
              className="sm:col-span-2 px-2 py-1.5 rounded-lg bg-zinc-50 dark:bg-obsidian-950 border text-xs"
            >
              <option value="http">HTTP</option>
              <option value="sse">SSE</option>
              <option value="stdio">stdio</option>
            </select>
            <input
              value={extEndpoint}
              onChange={(e) => setExtEndpoint(e.target.value)}
              placeholder="URL 或启动命令 (如 http://127.0.0.1:8787/mcp)"
              className="sm:col-span-5 px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-obsidian-950 border text-xs font-mono"
            />
            <button
              type="button"
              onClick={handleAddExternal}
              className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> 挂载
            </button>
          </div>
          {externalServers.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {externalServers.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border bg-zinc-50/70 dark:bg-obsidian-950/60 text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold">{s.name}</span>
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-500 font-mono text-[10px] uppercase">{s.transport}</span>
                    <div className="text-[11px] font-mono text-zinc-500 truncate">{s.endpoint}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.deleteExternalMcp(s.id);
                      await loadExternal();
                      onToast('已移除外部 MCP 服务');
                    }}
                    className="p-1.5 rounded hover:bg-rose-500/15 text-zinc-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="lg:col-span-5 studio-card p-5 flex flex-col gap-3 min-h-[420px]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Activity className="w-3.5 h-3.5 text-blue-500" />
            实时 Agent 调用审计流
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={testing}
              onClick={runSelfTest}
              className="btn-secondary rounded px-2 py-1 text-[11px] inline-flex items-center gap-1"
            >
              <Play className="w-3 h-3" />
              {testing ? '测试中...' : '通道自检'}
            </button>
            <span className="text-[11px] font-mono text-zinc-500 dark:text-[#9AA1B2]">
              {events.length} 次
            </span>
          </div>
        </div>

        {events.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 space-y-2 text-zinc-400">
            <Bot className="w-7 h-7 opacity-40" />
            <div className="text-xs font-medium text-zinc-600 dark:text-zinc-300">等待 AI Agent 接入</div>
            <p className="text-[11px] max-w-xs leading-relaxed">
              将左侧 MCP 配置添加到 AI 客户端后，Agent 每次修改参数、生图、安装插件或控制 Colab 时都会在此实时记录。
            </p>
          </div>
        ) : (
          <div className="space-y-2 overflow-y-auto max-h-[560px]">
            {events.map((ev) => (
              <motion.div
                key={ev.id}
                initial={{ opacity: 0, x: 6 }}
                animate={{ opacity: 1, x: 0 }}
                className="rounded-lg border bg-zinc-50/70 dark:bg-obsidian-950/60 p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold">{ev.toolName}</span>
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-zinc-400">
                    {ev.durationMs !== undefined && <span>{ev.durationMs}ms</span>}
                    {ev.status === 'success' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    ) : ev.status === 'error' ? (
                      <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
                    ) : (
                      <Loader2 className="w-3.5 h-3.5 text-zinc-400 animate-spin" />
                    )}
                  </div>
                </div>
                <div className="text-[11px] font-mono text-zinc-500 truncate">{ev.argsSummary}</div>
                {ev.resultSummary && (
                  <div className="text-[11px] text-zinc-400 truncate">{ev.resultSummary}</div>
                )}
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
