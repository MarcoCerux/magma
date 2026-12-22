/**
 * Tether QVAC Grid Enterprise Backend Adapter (KZ-027 / v0.9.5-qvac-grid-adapter)
 *
 * Bridges Magma's decentralized Trust, Anti-Model-Downgrade & 100% USDt Settlement
 * layer on top of Tether AI Research's pure C++ **QVAC Grid** inference engine
 * (H100 / B300 / Workstation GPUs exposing an OpenAI-compatible `/v1/*` API).
 *
 * Dual-engine Layer 3 architecture:
 *  - Consumer / Gaming GPUs (8-24 GB VRAM)  -> `@qvac/sdk` (local llama.cpp / QVAC Psy)
 *  - Enterprise Datacenter (H100 / B300)    -> `QVAC Grid` (pure C++, up to 2.6x vLLM)
 */

function buildAuthHeaders(apiKey = '') {
  const headers = { 'Content-Type': 'application/json' };
  const key = String(apiKey || '').trim();
  if (key) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

/**
 * Resolves the upstream model ID sent to QVAC Grid.
 * Supports optional `MAGMA_QVAC_GRID_MODEL_MAP` (JSON object mapping Magma catalog IDs
 * to local QVAC Grid served model names) or `MAGMA_QVAC_GRID_MODEL_OVERRIDE`.
 */
export function resolveGridModelName(magmaModelId, { modelMapJson = '', modelOverride = '' } = {}) {
  const override = String(modelOverride || '').trim();
  if (override) return override;
  const rawMap = String(modelMapJson || '').trim();
  if (rawMap) {
    try {
      const parsed = JSON.parse(rawMap);
      if (parsed && typeof parsed === 'object' && typeof parsed[magmaModelId] === 'string' && parsed[magmaModelId].trim()) {
        return parsed[magmaModelId].trim();
      }
    } catch {}
  }
  return String(magmaModelId || '').trim();
}

/**
 * Probes a local/datacenter QVAC Grid instance (`GET /v1/models`) to verify
 * reachability and discover loaded model IDs.
 */
export async function probeQvacGridModels(gridUrl, { apiKey = '', timeoutMs = 4000 } = {}) {
  const base = String(gridUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) {
    return { ok: false, models: [], error: 'Invalid MAGMA_QVAC_GRID_URL (must start with http:// or https://).' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${base}/v1/models`, {
      method: 'GET',
      headers: buildAuthHeaders(apiKey),
      signal: controller.signal,
    });
    if (!resp.ok) {
      return { ok: false, models: [], error: `QVAC Grid /v1/models returned HTTP ${resp.status}` };
    }
    const json = await resp.json().catch(() => ({}));
    const list = Array.isArray(json?.data)
      ? json.data.map((m) => String(m?.id || '').trim()).filter(Boolean)
      : [];
    return { ok: true, models: list };
  } catch (err) {
    return { ok: false, models: [], error: err?.message || String(err) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Parses a single OpenAI SSE line (`data: {...}` or `data: [DONE]`).
 * Pure helper for unit testing and streaming stability.
 */
export function parseOpenAiSseLine(rawLine) {
  const line = String(rawLine || '').trim();
  if (!line || !line.startsWith('data:')) return null;
  const payload = line.slice(5).trim();
  if (!payload) return null;
  if (payload === '[DONE]') return { done: true };
  try {
    const obj = JSON.parse(payload);
    const choice = Array.isArray(obj?.choices) ? obj.choices[0] : null;
    const deltaText =
      typeof choice?.delta?.content === 'string'
        ? choice.delta.content
        : typeof choice?.message?.content === 'string'
          ? choice.message.content
          : '';
    const usage = obj?.usage && typeof obj.usage === 'object' ? obj.usage : null;
    return {
      done: false,
      deltaText,
      finishReason: choice?.finish_reason || null,
      usage,
    };
  } catch {
    return null;
  }
}

/**
 * Streams a completion from Tether QVAC Grid (`POST /v1/chat/completions` with `stream: true`)
 * and forwards incremental token deltas via `onDelta(text)`.
 * Falls back transparently if the endpoint responds with non-streaming `application/json`.
 */
export async function streamQvacGridCompletion({
  gridUrl,
  apiKey = '',
  modelId,
  system = 'You are Magma running on Tether QVAC Grid.',
  prompt,
  maxTokens = 512,
  onDelta,
  timeoutMs = 180000,
}) {
  const base = String(gridUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) {
    const err = new Error('Invalid MAGMA_QVAC_GRID_URL.');
    err.httpStatus = 503;
    throw err;
  }

  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: buildAuthHeaders(apiKey),
      body: JSON.stringify({
        model: modelId,
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      let detail = `QVAC Grid HTTP ${resp.status}`;
      try {
        const j = await resp.json();
        if (j?.error?.message) detail = j.error.message;
        else if (typeof j?.error === 'string') detail = j.error;
      } catch {}
      const err = new Error(detail);
      err.httpStatus = resp.status === 404 || resp.status === 503 ? 503 : 502;
      throw err;
    }

    const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
    let fullText = '';
    let promptTokens = 0;
    let completionTokens = 0;
    let streamedChars = 0;
    const maxApproxChars = maxTokens * 6;

    if (contentType.includes('application/json') && !contentType.includes('event-stream')) {
      const json = await resp.json();
      const text = String(json?.choices?.[0]?.message?.content || '');
      if (text) {
        fullText = text;
        if (typeof onDelta === 'function') onDelta(text);
      }
      if (json?.usage) {
        promptTokens = Number(json.usage.prompt_tokens || 0);
        completionTokens = Number(json.usage.completion_tokens || 0);
      }
    } else {
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const rawLine of lines) {
          const parsed = parseOpenAiSseLine(rawLine);
          if (!parsed) continue;
          if (parsed.done) break;
          if (parsed.deltaText) {
            fullText += parsed.deltaText;
            if (streamedChars < maxApproxChars && typeof onDelta === 'function') {
              onDelta(parsed.deltaText);
              streamedChars += parsed.deltaText.length;
            }
          }
          if (parsed.usage) {
            if (Number(parsed.usage.prompt_tokens) > 0) promptTokens = Number(parsed.usage.prompt_tokens);
            if (Number(parsed.usage.completion_tokens) > 0) completionTokens = Number(parsed.usage.completion_tokens);
          }
        }
      }
    }

    const elapsedMs = Math.max(1, Date.now() - t0);
    const estPrompt = promptTokens || Math.max(1, Math.ceil(`${system}\n${prompt}`.length / 4));
    const estCompletion = completionTokens || Math.max(1, Math.ceil(fullText.length / 4));
    const tokPerSec = Number(((estCompletion * 1000) / elapsedMs).toFixed(1));

    return {
      content: fullText.trim(),
      promptTokens: estPrompt,
      completionTokens: Math.min(maxTokens, estCompletion),
      tokPerSec,
      elapsedMs,
    };
  } finally {
    clearTimeout(timer);
  }
}
