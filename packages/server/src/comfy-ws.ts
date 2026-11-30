import WebSocket from 'ws';
import { ComfyInstance } from '@langbai/core';

export interface ComfyLiveProgressEvent {
  promptId?: string;
  nodeId?: string;
  step?: number;
  maxSteps?: number;
  previewDataUrl?: string;
  error?: string;
}

class ComfyWsBridge {
  private ws: WebSocket | null = null;
  private connectedInstanceId: string | null = null;
  private onProgress: (ev: ComfyLiveProgressEvent) => void = () => {};

  setListener(fn: (ev: ComfyLiveProgressEvent) => void): void {
    this.onProgress = fn;
  }

  connect(instance: ComfyInstance, clientId: string): void {
    if (this.connectedInstanceId === instance.id && this.ws?.readyState === WebSocket.OPEN) {
      return;
    }
    this.disconnect();

    try {
      const wsBase = instance.url
        .replace(/^https:\/\//i, 'wss://')
        .replace(/^http:\/\//i, 'ws://')
        .replace(/\/+$/, '');
      const wsUrl = `${wsBase}/ws?clientId=${encodeURIComponent(clientId)}`;
      const headers: Record<string, string> = {};
      if (instance.authHeader) headers['Authorization'] = instance.authHeader;

      const socket = new WebSocket(wsUrl, { headers });
      this.ws = socket;
      this.connectedInstanceId = instance.id;

      socket.on('message', (raw, isBinary) => {
        try {
          // ComfyUI sends binary preview frames: [uint32 eventType (1=PREVIEW)][uint32 format (1=JPEG,2=PNG)][image bytes]
          if (isBinary && Buffer.isBuffer(raw) && raw.length > 8) {
            const eventType = raw.readUInt32BE(0);
            const imgFormat = raw.readUInt32BE(4);
            if (eventType === 1 && (imgFormat === 1 || imgFormat === 2)) {
              const mime = imgFormat === 2 ? 'image/png' : 'image/jpeg';
              const b64 = raw.subarray(8).toString('base64');
              this.onProgress({ previewDataUrl: `data:${mime};base64,${b64}` });
            }
            return;
          }

          if (typeof raw !== 'string' && !Buffer.isBuffer(raw)) return;
          const text = raw.toString('utf-8');
          if (!text.startsWith('{')) return;
          const msg = JSON.parse(text) as { type: string; data?: Record<string, unknown> };
          const data = msg.data ?? {};

          if (msg.type === 'executing') {
            this.onProgress({
              promptId: typeof data.prompt_id === 'string' ? data.prompt_id : undefined,
              nodeId: typeof data.node === 'string' ? data.node : undefined,
            });
          } else if (msg.type === 'progress') {
            this.onProgress({
              promptId: typeof data.prompt_id === 'string' ? data.prompt_id : undefined,
              nodeId: typeof data.node === 'string' ? data.node : undefined,
              step: typeof data.value === 'number' ? data.value : undefined,
              maxSteps: typeof data.max === 'number' ? data.max : undefined,
            });
          } else if (msg.type === 'execution_error') {
            this.onProgress({
              promptId: typeof data.prompt_id === 'string' ? data.prompt_id : undefined,
              error: typeof data.exception_message === 'string' ? data.exception_message : 'Execution error',
            });
          }
        } catch {
          // ignore non-JSON frames
        }
      });

      socket.on('error', () => {
        // silent reconnect on next probe
      });

      socket.on('close', () => {
        if (this.ws === socket) {
          this.ws = null;
          this.connectedInstanceId = null;
        }
      });
    } catch {
      this.ws = null;
      this.connectedInstanceId = null;
    }
  }

  disconnect(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
      this.connectedInstanceId = null;
    }
  }
}

export const comfyWsBridge = new ComfyWsBridge();
