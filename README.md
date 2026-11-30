# Langbai ComfyUI Workbench

> **告别密密麻麻的节点连线 —— 简洁、高级、全自动适配任意插件与工作流的下一代 ComfyUI 工作台**

[![License: MIT](https://img.shields.io/badge/License-MIT-indigo.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue.svg)](https://www.typescriptlang.org/)
[![MCP Ready](https://img.shields.io/badge/MCP-Full%20Privilege-emerald.svg)](#mcp-agent-服务全权调用)

**Langbai ComfyUI Workbench** 是一个开源的现代化 ComfyUI 本地工作台与 AI Agent 控制中枢。它通过 **通用工作流语义编译引擎（Universal Workflow-to-UI Compiler）**，将任意复杂的 ComfyUI 工作流与第三方作者开发的自定义插件节点，自动转化为极简、高级、带物理弹簧动效的创作界面。

---

## 核心特性

- **零连线 · 三层渐进式防臃肿工作台**
  - **常用模式**：默认只展示置顶核心参数 + 快捷分辨率比例（`1:1` / `3:4` / `4:3` / `16:9` / `9:16`）+ 宽高互换 + Seed 锁定/随机 + `Ctrl+↑/↓` 提示词权重快捷键。
  - **全部分组模式**：自动将所有未连线输入按语义归类为 5 个抽屉（提示词 / 模型与 LoRA / 画布与媒体 / 采样控制 / 第三方插件节点），其中第三方插件默认折叠，支持实时搜索。
  - **节点透视模式**：无连线透视每个核心节点与自定义插件的原始输入，任意参数一键置顶到常用面板。
  - **拖拽即导入**：支持将任意 ComfyUI `.json`（API 或原生连线图）或 **ComfyUI 生成的 `.png` 原图** 直接拖入窗口自动解析工作流；内置 **缺失插件节点预检**，导入即标红缺失节点并给出 GitHub 检索入口。
- **内置高频创作刚需工具**
  - **自定义可搜索下拉列表**：大模型 / UNET / LoRA / VAE / 采样器 / 调度器均支持键盘检索过滤。
  - **局部重绘遮罩画板（Inpaint Mask）**：内置画笔/橡皮擦/画笔大小调节，直接导出 ComfyUI 标准 Alpha 遮罩 PNG 上传。
  - **连续批跑 & 参数对比（X-Axis Sweep）**：支持 `×1 / ×2 / ×4 / ×8` 连续生成，或对任意参数输入多组候选值自动排队对比。
  - **Lightroom 式图库与参数回溯**：每张图完整记录参数快照与耗时，支持收藏筛选、查看参数明细、**一键复用参数**与原图保存。
- **独立 Windows `.exe` 桌面软件 + 本机内核维护**
  - Electron 独立打包便携 `.exe`，内置无边框标题栏、可拖拽调节宽度的专业分栏、`ErrorBoundary` 防白屏隔离与深浅双主题。
  - 工作台内一键下载安装 ComfyUI、更新内核、批量更新/安装 Git 插件、修复依赖；内置 **显存策略（`--lowvram`/`--medvram`/`--fp16-vae`/`--cpu-vae`）**、**国内镜像加速（`hf-mirror.com`）** 与 **外部共享模型目录（自动生成 `extra_model_paths.yaml`）**。
- **Google Colab 专属算力优化与计费护卫**
  - 配套零依赖 [`colab/colab_bridge.py`](./colab/colab_bridge.py) 与一键笔记本 [`colab/Langbai_ComfyUI_Colab.ipynb`](./colab/Langbai_ComfyUI_Colab.ipynb)。
  - 实时显示使用时长、GPU/VRAM/RAM/Disk 规格、消耗速率（CU/h）、已消耗与剩余额度、模型下载进度队列，以及**一键手动关闭机子**（调用 `google.colab.runtime.unassign()` 立即停止计费）。
- **实时硬件监控 + 原生 WebSocket 步数进度**
  - 顶栏与硬件抽屉实时监控 CPU / RAM / 磁盘 / NVIDIA GPU 利用率、显存、温度与功耗；直连 ComfyUI `/ws` 推送当前执行节点名与实时步数进度。
- **全权限 MCP Server（AI Agent 接管一切）**
  - 内置标准 `@modelcontextprotocol/sdk` MCP Server（`@langbai/mcp-server`），12 项全权工具，调用 `run_workflow` 时未传参数默认 100% 沿用当前工作流配置。

---

## 核心难点解法：如何完美适配任意第三方插件且界面不臃肿？

```mermaid
flowchart LR
    A[任意 ComfyUI 工作流 JSON\nAPI / UI 格式] --> C[Universal Workflow-to-UI Compiler]
    B[ComfyUI /object_info\n含全部第三方作者插件] --> C
    C --> D[Layer 1: 动态控件推断\nCOMBO / Slider / Seed / Media / Toggle]
    D --> E[Layer 2: 5 大语义聚类\nPrompt / Models / Canvas / Sampling / Plugins]
    E --> F[Layer 3: 三层渐进披露\nFocus 极简 ↔ Studio 抽屉 ↔ Nodes 透视 + 一键置顶]
    F <--> G[实时状态同步\nWebSocket ↔ 全权限 MCP Agent]
```

---

## 快速开始

### 环境要求
- Node.js `>= 18`
- Git & Python `>= 3.10`（如需使用本机托管 ComfyUI 一键安装功能）

### 桌面端 `.exe` 一键打包（Windows）

```bash
npm install
npm run build:exe
# 生成独立便携版可执行文件：
# packages/desktop/release/Langbai-ComfyUI-Workbench-1.0.0-x64.exe
```

内置 Electron 桌面壳、自托管后端与 MCP Server，双击 `.exe` 即可直接启动使用，无需打开任何命令行窗口。推送 `v*` 标签时也会通过 [`.github/workflows/release.yml`](./.github/workflows/release.yml) 自动构建 Windows `.exe`。

### 开发模式启动

```bash
git clone https://github.com/2786886095/Langbai-comfyui.git
cd Langbai-comfyui
npm install
npm run build
npm run dev
```

启动后访问：`http://localhost:5173`（后端 API 与 WebSocket 运行在 `http://127.0.0.1:3900`）。

生产单进程启动（后端直接托管编译后的前端静态资源）：

```bash
npm run build
npm run start
# 访问 http://127.0.0.1:3900
```

---

## MCP Agent 服务（全权调用）

在你的 AI 客户端（Antigravity / Claude Desktop / Cursor 等）中加入以下 MCP 配置：

```json
{
  "mcpServers": {
    "langbai-comfyui": {
      "command": "node",
      "args": ["/绝对路径/Langbai-comfyui/packages/mcp-server/dist/index.js"],
      "env": {
        "LANGBAI_SERVER_URL": "http://127.0.0.1:3900"
      }
    }
  }
}
```

### 已开放的 12 项全权 MCP 工具
- `get_workbench_state` / `get_system_telemetry`
- `list_workflows` / `switch_workflow` / `import_workflow`
- `update_workflow_params` / `run_workflow` / `control_queue`
- `search_installed_nodes`
- `manage_instances` / `manage_local_kernel` / `manage_colab_runtime`

---

## Google Colab 一键接入指南

1. 在 Google Colab 中打开 [`colab/Langbai_ComfyUI_Colab.ipynb`](./colab/Langbai_ComfyUI_Colab.ipynb) 并选择 GPU（如 T4 / L4 / A100）。
2. 依次运行两个单元格，控制台将输出两个 Cloudflare 公网隧道地址：
   - `ComfyUI URL`
   - `Langbai Bridge URL`
3. 在工作台「**实例与 Colab**」中填入这两个地址，即可实时查看使用时长、显存、额度消耗、下发模型下载并支持一键销毁停止计费。

---

## 仓库目录结构

```text
Langbai-comfyui/
├── packages/
│   ├── core/        # 通用工作流语义编译器、类型系统与内置预设工作流
│   ├── server/      # Express + WebSocket 后端、硬件监控、内核生命周期、Colab 管理器
│   ├── mcp-server/  # 全权限 MCP Server (stdio)
│   └── web/         # React + Tailwind + Framer Motion 极简工作室前端
├── colab/
│   ├── colab_bridge.py            # 零依赖 Python Colab 监控/下载/销毁桥接端
│   └── Langbai_ComfyUI_Colab.ipynb # Google Colab 一键启动笔记本
└── package.json
```

## License

[MIT](./LICENSE)
