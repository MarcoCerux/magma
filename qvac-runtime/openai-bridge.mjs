/**
 * Magma OpenAI-Compatible API Gateway Bridge (`/v1/models`, `/v1/chat/completions`)
 * Pure zero-dependency ESM module — 100% unit-testable without GPU / QVAC runtime.
 * Enforces strict Anti-Model-Downgrade (HTTP 503) and X-Magma-* transparency headers.
 */

export const OPENAI_SSE_DONE = 'data: [DONE]\n\n';
export const DEFAULT_MODEL_ID = 'GEMMA4_4B_MULTIMODAL_Q4_K_M';

const MODEL_ALIASES = Object.freeze({
  'qwen3-8b': 'QWEN3_8B_INST_Q4_K_M',
  'qwen-3-8b': 'QWEN3_8B_INST_Q4_K_M',
  qwen3_8b: 'QWEN3_8B_INST_Q4_K_M',
  qwen3_8b_inst_q4_k_m: 'QWEN3_8B_INST_Q4_K_M',
  'qwen3-4b': 'QWEN3_4B_INST_Q4_K_M',
  'qwen-3-4b': 'QWEN3_4B_INST_Q4_K_M',
  qwen3_4b: 'QWEN3_4B_INST_Q4_K_M',
  qwen3_4b_inst_q4_k_m: 'QWEN3_4B_INST_Q4_K_M',
  gemma4: 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
  'gemma-4': 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
  'gemma4-4b': 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
  'gemma-4-4b': 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
  gemma4_4b: 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
  gemma4_4b_multimodal_q4_k_m: 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
  medpsy: 'HEALTHCARE_4B_MEDICAL_Q4_K_M',
  'medpsy-4b': 'HEALTHCARE_4B_MEDICAL_Q4_K_M',
  'tether-medpsy': 'HEALTHCARE_4B_MEDICAL_Q4_K_M',
  healthcare_4b_medical_q4_k_m: 'HEALTHCARE_4B_MEDICAL_Q4_K_M',
  translatepsy: 'TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M',
  'translatepsy-4b': 'TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M',
  'tether-translatepsy': 'TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M',
  translatepsy_afrislm_4b_translation_q4_k_m: 'TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M',
  visionpsy: 'VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M',
  'visionpsy-nano': 'VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M',
  'tether-visionpsy': 'VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M',
  visionpsy_nano_460m_multimodal_q4_k_m: 'VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M',
  'qwen3.5-9b': 'QWEN3_5_9B_MULTIMODAL_Q4_K_M',
  'qwen3-5-9b': 'QWEN3_5_9B_MULTIMODAL_Q4_K_M',
  qwen3_5_9b_multimodal_q4_k_m: 'QWEN3_5_9B_MULTIMODAL_Q4_K_M',
  'qwen3-600m': 'QWEN3_600M_INST_Q4',
  'qwen3-0.6b': 'QWEN3_600M_INST_Q4',
  qwen3_600m: 'QWEN3_600M_INST_Q4',
  qwen3_600m_inst_q4: 'QWEN3_600M_INST_Q4',
  'gemma4-31b': 'GEMMA4_31B_MULTIMODAL_Q4_K_M',
  'gemma-4-31b': 'GEMMA4_31B_MULTIMODAL_Q4_K_M',
  gemma4_31b: 'GEMMA4_31B_MULTIMODAL_Q4_K_M',
  gemma4_31b_multimodal_q4_k_m: 'GEMMA4_31B_MULTIMODAL_Q4_K_M',
  'qwen3.8-27b': 'QWEN3_8_27B_MULTIMODAL_UD_Q4_K_XL',
  'qwen3-8-27b': 'QWEN3_8_27B_MULTIMODAL_UD_Q4_K_XL',
  qwen3_8_27b_multimodal_ud_q4_k_xl: 'QWEN3_8_27B_MULTIMODAL_UD_Q4_K_XL',
  'qwen3.8-177b': 'QWEN3_8_FLASH_NEXT_177B_MULTIMODAL_UD_Q4_K_XL_SHARD',
  'qwen3-8-177b': 'QWEN3_8_FLASH_NEXT_177B_MULTIMODAL_UD_Q4_K_XL_SHARD',
  qwen3_8_flash_next_177b_multimodal_ud_q4_k_xl_shard: 'QWEN3_8_FLASH_NEXT_177B_MULTIMODAL_UD_Q4_K_XL_SHARD',
});

const HEAVY_UNAVAILABLE_PATTERNS = [
  /27b/i,
  /31b/i,
  /35b/i,
  /70b/i,
  /72b/i,
  /177b/i,
  /304b/i,
  /405b/i,
  /deepseek/i,
];

function extractMessageText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof part.text === 'string') return part.text;
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return content == null ? '' : String(content);
}

/**
 * Builds an OpenAI-compatible `GET /v1/models` list payload enriched with `magma_meta`.
 */
export function buildOpenAiModelsResponse(modelsCatalog = [], nowSec = Math.floor(Date.now() / 1000)) {
  const created = Number(nowSec);
  const data = (modelsCatalog || []).map((m) => ({
    id: String(m.id),
    object: 'model',
    created,
    owned_by: 'magma-trust-network',
    magma_meta: {
      class: m.cls || 'LaptopGpu',
      class_label: m.classLabel || '',
      vram_mib: Number(m.vram || 0),
      vram_label: m.vramLabel || '',
      cu_multiplier: Number(m.mult || 1),
      supports_thinking: Boolean(m.supportsThinking),
      ...(m.family ? { family: String(m.family) } : {}),
      ...(m.vertical ? { vertical: String(m.vertical) } : {}),
      available:
        m.available !== undefined
          ? Boolean(m.available)
          : m.cls !== 'Workstation' && m.cls !== 'ClusterXL',
    },
  }));

  return {
    object: 'list',
    data,
  };
}

/**
 * Parses and validates an OpenAI `POST /v1/chat/completions` request against the local catalog
 * and optional `eligibleModels` list, strictly enforcing Anti-Model-Downgrade (HTTP 503).
 */
export function parseOpenAiChatRequest(
  body = {},
  catalog = [],
  { eligibleModels = null, activeModelId = DEFAULT_MODEL_ID } = {}
) {
  if (!body || typeof body !== 'object') {
    return {
      ok: false,
      status: 400,
      error: {
        message: 'Invalid JSON request body for /v1/chat/completions.',
        type: 'invalid_request_error',
        code: 'invalid_body',
      },
    };
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return {
      ok: false,
      status: 400,
      error: {
        message: 'Field `messages` must be a non-empty array of OpenAI chat messages.',
        type: 'invalid_request_error',
        code: 'missing_messages',
      },
    };
  }

  const defaultModel = activeModelId || DEFAULT_MODEL_ID;
  const rawModel = typeof body.model === 'string' ? body.model.trim() : '';
  const aliasKey = rawModel.toLowerCase();

  let resolvedModel = defaultModel;
  if (rawModel && aliasKey !== 'magma-default') {
    if (Object.prototype.hasOwnProperty.call(MODEL_ALIASES, aliasKey)) {
      resolvedModel = MODEL_ALIASES[aliasKey];
    } else {
      const exactMatch = (catalog || []).find(
        (m) => String(m.id).toLowerCase() === aliasKey
      );
      resolvedModel = exactMatch ? exactMatch.id : rawModel;
    }
  }

  const catalogEntry = (catalog || []).find((m) => m.id === resolvedModel) || null;
  const isHeavyExplicit =
    Boolean(rawModel) &&
    (HEAVY_UNAVAILABLE_PATTERNS.some((re) => re.test(rawModel) || re.test(resolvedModel)) ||
      catalogEntry?.cls === 'Workstation' ||
      catalogEntry?.cls === 'ClusterXL' ||
      catalogEntry?.available === false);

  let downgradeViolation = false;
  if (Array.isArray(eligibleModels)) {
    if (!eligibleModels.includes(resolvedModel)) {
      downgradeViolation = true;
    }
  } else {
    if (isHeavyExplicit) {
      downgradeViolation = true;
    } else if (rawModel && (catalog || []).length > 0 && !catalogEntry) {
      downgradeViolation = true;
    }
  }

  if (downgradeViolation) {
    return {
      ok: false,
      status: 503,
      requestedModel: rawModel || resolvedModel,
      resolvedModel,
      error: {
        message: `Model '${rawModel || resolvedModel}' is not available on this worker node. Silent model downgrade is prohibited by Magma Trust Protocol (Anti-Model-Downgrade).`,
        type: 'magma_anti_downgrade_error',
        code: 'model_not_available_no_downgrade',
      },
    };
  }

  const systemParts = [];
  const conversationTurns = [];
  for (const msg of body.messages) {
    if (!msg || typeof msg !== 'object') continue;
    const role = String(msg.role || 'user').trim().toLowerCase();
    const text = extractMessageText(msg.content).trim();
    if (!text) continue;
    if (role === 'system' || role === 'developer') {
      systemParts.push(text);
    } else {
      conversationTurns.push({ role, text });
    }
  }

  if (conversationTurns.length === 0) {
    return {
      ok: false,
      status: 400,
      error: {
        message: 'At least one non-empty user/assistant message is required.',
        type: 'invalid_request_error',
        code: 'empty_messages',
      },
    };
  }

  const systemPrompt =
    systemParts.length > 0
      ? systemParts.join('\n\n')
      : 'You are Magma AI running on Tether QVAC. Respond clearly, accurately, and concisely.';

  let userPrompt;
  if (conversationTurns.length === 1 && conversationTurns[0].role === 'user') {
    userPrompt = conversationTurns[0].text;
  } else {
    userPrompt = conversationTurns
      .map((turn) => {
        const label =
          turn.role === 'assistant' ? 'Assistant' : turn.role === 'tool' ? 'Tool' : 'User';
        return `${label}: ${turn.text}`;
      })
      .join('\n\n');
  }

  const rawEffort = String(body.reasoning_effort || 'low').trim().toLowerCase();
  const thinkingMode = rawEffort === 'medium' || rawEffort === 'high' ? 'deep' : 'fast';
  const stream = Boolean(body.stream);
  const maxTokens =
    body.max_tokens !== undefined && Number.isFinite(Number(body.max_tokens))
      ? Math.max(1, Math.round(Number(body.max_tokens)))
      : undefined;
  const temperature =
    body.temperature !== undefined && Number.isFinite(Number(body.temperature))
      ? Number(body.temperature)
      : undefined;
  const workload = String(body.workload || '').trim().toLowerCase() === 'code' ? 'code' : 'chat';

  return {
    ok: true,
    status: 200,
    model: resolvedModel,
    requestedModel: rawModel || resolvedModel,
    catalogEntry,
    systemPrompt,
    userPrompt,
    stream,
    maxTokens,
    temperature,
    reasoningEffort: rawEffort,
    thinkingMode,
    thinking: thinkingMode === 'deep',
    workload,
  };
}

/**
 * Builds standard `X-Magma-*` transparency & metering HTTP response headers.
 */
export function buildMagmaTransparencyHeaders({
  modelId = '',
  modelClass = '',
  thinkingMode = 'fast',
  cuUsed = 0,
  usdtMicroCost = 0,
  workerId = 'local-worker',
  profileName = 'internal-staging',
} = {}) {
  const safeCu = Math.max(0, Math.round(Number(cuUsed || 0)));
  const safeMicro = Math.max(0, Number(usdtMicroCost || 0));
  return {
    'X-Magma-Model-Class': String(modelClass || modelId || 'LaptopGpu'),
    'X-Magma-Thinking-Mode': String(thinkingMode || 'fast'),
    'X-Magma-CU-Used': String(safeCu),
    'X-Magma-Estimated-USDt': (safeMicro / 1_000_000).toFixed(6),
    'X-Magma-Anti-Downgrade': 'enforced',
    'X-Magma-Worker-Id': String(workerId || 'local-worker'),
    'X-Magma-Profile': String(profileName || 'internal-staging'),
  };
}

/**
 * Builds an OpenAI-compatible `chat.completion` JSON response with embedded `magma_receipt`.
 */
export function buildOpenAiChatCompletion({
  id,
  model,
  content = '',
  promptTokens = 0,
  completionTokens = 0,
  created = Math.floor(Date.now() / 1000),
  magmaHeaders = {},
} = {}) {
  const pt = Math.max(0, Math.round(Number(promptTokens || 0)));
  const ct = Math.max(0, Math.round(Number(completionTokens || 0)));
  const ts = Number(created);
  return {
    id: id || `chatcmpl-magma-${ts}`,
    object: 'chat.completion',
    created: ts,
    model: String(model || ''),
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: String(content || ''),
        },
        finish_reason: 'stop',
      },
    ],
    usage: {
      prompt_tokens: pt,
      completion_tokens: ct,
      total_tokens: pt + ct,
    },
    magma_receipt: {
      model_class: magmaHeaders['X-Magma-Model-Class'] || '',
      thinking_mode: magmaHeaders['X-Magma-Thinking-Mode'] || 'fast',
      cu_used: Number(magmaHeaders['X-Magma-CU-Used'] || 0),
      estimated_usdt: magmaHeaders['X-Magma-Estimated-USDt'] || '0.000000',
      anti_downgrade: magmaHeaders['X-Magma-Anti-Downgrade'] || 'enforced',
      worker_id: magmaHeaders['X-Magma-Worker-Id'] || '',
      profile: magmaHeaders['X-Magma-Profile'] || '',
    },
  };
}

/**
 * Formats a single OpenAI-compatible SSE chunk (`chat.completion.chunk`).
 */
export function buildOpenAiSseChunk({
  id,
  model,
  delta = {},
  finishReason = null,
  created = Math.floor(Date.now() / 1000),
} = {}) {
  const payload = {
    id: id || `chatcmpl-magma-${Number(created)}`,
    object: 'chat.completion.chunk',
    created: Number(created),
    model: String(model || ''),
    choices: [
      {
        index: 0,
        delta,
        finish_reason: finishReason,
      },
    ],
  };
  return `data: ${JSON.stringify(payload)}\n\n`;
}
