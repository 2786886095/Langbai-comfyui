export interface TranslateRequest {
  text: string;
  provider?: 'google' | 'openai';
  from?: string;
  to?: string;
  openaiBaseUrl?: string;
  openaiApiKey?: string;
  openaiModel?: string;
}

export async function translatePrompt(req: TranslateRequest): Promise<{ translated: string; provider: string }> {
  const text = (req.text ?? '').trim();
  if (!text) return { translated: '', provider: req.provider ?? 'google' };

  if (req.provider === 'openai' && req.openaiBaseUrl && req.openaiApiKey) {
    const base = req.openaiBaseUrl.replace(/\/+$/, '');
    const model = req.openaiModel || 'gpt-4o-mini';
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${req.openaiApiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content:
              'You translate Chinese image-generation prompts into clean, comma-separated English Danbooru/SD/Flux prompt tags. Preserve any existing English tags and weight syntax like (tag:1.2). Output ONLY the translated prompt with no explanation.',
          },
          { role: 'user', content: text },
        ],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`自定义翻译 API 失败 (HTTP ${res.status})`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const translated = data.choices?.[0]?.message?.content?.trim() ?? '';
    return { translated, provider: 'openai' };
  }

  // Free Google Translate endpoint (same as novelai-image-desktop default)
  const sl = req.from || 'zh-CN';
  const tl = req.to || 'en';
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Langbai-ComfyUI-Workbench/1.0' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Google 翻译请求失败 (HTTP ${res.status})`);
  const data = (await res.json()) as unknown[];
  const segments = Array.isArray(data?.[0]) ? (data[0] as unknown[][]) : [];
  const translated = segments.map((seg) => (typeof seg?.[0] === 'string' ? seg[0] : '')).join('').trim();
  return { translated, provider: 'google' };
}
