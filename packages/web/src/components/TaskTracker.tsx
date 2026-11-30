import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Activity, ChevronDown, ChevronUp, Download, Loader2, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';

export interface TrackedTask {
  id: string;
  kind: 'generation' | 'model' | 'tagpack' | 'colab' | 'other';
  title: string;
  detail?: string;
  progress: number; // 0..100
  status: 'running' | 'queued' | 'done' | 'error';
}

interface Props {
  tasks: TrackedTask[];
}

export const TaskTracker: React.FC<Props> = ({ tasks }) => {
  const [expanded, setExpanded] = useState(false);

  const activeTasks = tasks.filter((t) => t.status === 'running' || t.status === 'queued');
  if (tasks.length === 0) return null;

  const avgProgress =
    activeTasks.length > 0
      ? Math.round(activeTasks.reduce((acc, t) => acc + Math.max(0, Math.min(100, t.progress)), 0) / activeTasks.length)
      : 100;

  return (
    <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2 pointer-events-auto">
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.16 }}
            className="w-80 rounded-xl bg-panel border border-border-subtle shadow-2xl overflow-hidden"
          >
            <div className="px-3.5 py-2.5 border-b border-border-subtle flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
                <Activity className="w-3.5 h-3.5 text-accent" />
                <span>后台任务追踪 ({tasks.length})</span>
              </div>
              <button
                onClick={() => setExpanded(false)}
                className="p-1 rounded hover:bg-surface-hover text-ink-muted"
                title="收起"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto divide-y divide-border-subtle/70">
              {tasks.map((task) => (
                <div key={task.id} className="px-3.5 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {task.status === 'running' ? (
                        <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
                      ) : task.status === 'done' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : task.status === 'error' ? (
                        <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      ) : task.kind === 'generation' ? (
                        <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-accent shrink-0" />
                      )}
                      <span className="font-medium text-ink-primary truncate">{task.title}</span>
                    </div>
                    <span className="font-mono text-[11px] text-ink-muted shrink-0">
                      {task.status === 'running' ? `${Math.round(task.progress)}%` : task.status === 'done' ? '完成' : task.status === 'error' ? '失败' : '排队'}
                    </span>
                  </div>
                  {task.detail && <div className="text-[11px] text-ink-muted truncate">{task.detail}</div>}
                  {task.status === 'running' && (
                    <div className="h-1.5 w-full rounded-full bg-surface-subtle overflow-hidden">
                      <div
                        className="h-full bg-accent transition-all duration-300"
                        style={{ width: `${Math.max(4, Math.min(100, task.progress))}%` }}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <button
        onClick={() => setExpanded((v) => !v)}
        className="flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-panel border border-border-subtle shadow-lg hover:border-accent/50 transition-colors text-xs"
      >
        {activeTasks.length > 0 ? (
          <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
        )}
        <span className="font-medium text-ink-primary">
          {activeTasks.length > 0 ? `进行中 ${activeTasks.length} 项 · ${avgProgress}%` : `已完成 ${tasks.length} 项任务`}
        </span>
        {expanded ? <ChevronDown className="w-3.5 h-3.5 text-ink-muted" /> : <ChevronUp className="w-3.5 h-3.5 text-ink-muted" />}
      </button>
    </div>
  );
};
