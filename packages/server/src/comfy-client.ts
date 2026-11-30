import { ComfyApiPrompt, ComfyInstance, ComfyObjectInfo } from '@langbai/core';

function buildHeaders(instance: ComfyInstance, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (instance.authHeader) {
    headers['Authorization'] = instance.authHeader;
  }
  return headers;
}

function cleanUrl(base: string, pathname: string): string {
  return `${base.replace(/\/+$/, '')}${pathname}`;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 5000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function probeComfyInstance(instance: ComfyInstance): Promise<{
  online: boolean;
  latencyMs?: number;
  systemStats?: Record<string, unknown>;
}> {
  const start = Date.now();
  try {
    const res = await fetchWithTimeout(
      cleanUrl(instance.url, '/system_stats'),
      { headers: buildHeaders(instance) },
      3500
    );
    if (!res.ok) return { online: false };
    const data = (await res.json()) as Record<string, unknown>;
    return {
      online: true,
      latencyMs: Date.now() - start,
      systemStats: data,
    };
  } catch {
    return { online: false };
  }
}

export async function fetchObjectInfo(instance: ComfyInstance): Promise<ComfyObjectInfo | null> {
  try {
    const res = await fetchWithTimeout(
      cleanUrl(instance.url, '/object_info'),
      { headers: buildHeaders(instance) },
      12000
    );
    if (!res.ok) return null;
    return (await res.json()) as ComfyObjectInfo;
  } catch {
    return null;
  }
}

export async function submitComfyPrompt(
  instance: ComfyInstance,
  prompt: ComfyApiPrompt,
  clientId: string
): Promise<{ prompt_id: string; number?: number; node_errors?: Record<string, unknown> }> {
  const res = await fetchWithTimeout(
    cleanUrl(instance.url, '/prompt'),
    {
      method: 'POST',
      headers: buildHeaders(instance, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prompt, client_id: clientId }),
    },
    15000
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`ComfyUI /prompt error (${res.status}): ${text}`);
  }
  return (await res.json()) as {
    prompt_id: string;
    number?: number;
    node_errors?: Record<string, unknown>;
  };
}

export async function fetchComfyHistory(
  instance: ComfyInstance,
  promptId: string
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchWithTimeout(
      cleanUrl(instance.url, `/history/${encodeURIComponent(promptId)}`),
      { headers: buildHeaders(instance) },
      5000
    );
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function interruptComfy(instance: ComfyInstance): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(
      cleanUrl(instance.url, '/interrupt'),
      { method: 'POST', headers: buildHeaders(instance) },
      4000
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function clearComfyQueue(instance: ComfyInstance): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(
      cleanUrl(instance.url, '/queue'),
      {
        method: 'POST',
        headers: buildHeaders(instance, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ clear: true }),
      },
      4000
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function uploadImageToComfy(
  instance: ComfyInstance,
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<{ name: string; subfolder: string; type: string }> {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType || 'image/png' });
  form.append('image', blob, filename);
  form.append('overwrite', 'true');

  const res = await fetchWithTimeout(
    cleanUrl(instance.url, '/upload/image'),
    {
      method: 'POST',
      headers: buildHeaders(instance),
      body: form,
    },
    15000
  );
  if (!res.ok) {
    throw new Error(`Upload failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as { name: string; subfolder: string; type: string };
}
