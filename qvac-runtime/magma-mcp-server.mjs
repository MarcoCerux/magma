/**
 * Magma Compute Dual-Transport MCP Server (Spec 2025-03-26)
 * - Pure zero-dependency Node.js ESM
 * - Transport 1: Exported `handleMcpRequest(msg, opts)` for Streamable HTTP (`POST /mcp`)
 * - Transport 2: Stdio JSON-RPC 2.0 CLI (`node qvac-runtime/magma-mcp-server.mjs`)
 *
 * CRITICAL STDIO RULE: NEVER write diagnostic text to stdout.
 * All diagnostic output goes strictly to `process.stderr.write(...)`.
 */
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

export const MCP_PROTOCOL_VERSION = '2025-03-26';
export const MCP_SERVER_INFO = Object.freeze({
  name: 'magma-compute-mcp',
  version: '0.5.0',
});

export const MCP_TOOLS = Object.freeze([
  {
    name: 'magma_get_network_status',
    description:
      'Returns live Magma Trust Network health, active CMDB client profile, Tether WDK wallet mode (Anvil / Sepolia / Arbitrum ERC-4337 Gasless), and online P2P worker peer count.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'magma_list_models',
    description:
      'Lists available open-weight QVAC models, VRAM requirements, Compute Unit (CU) multipliers, and online GPU hardware passports without silent downgrade.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'magma_run_inference',
    description:
      'Executes verified local/P2P AI inference via Magma OpenAI-compatible gateway (/v1/chat/completions) with Anti-Model-Downgrade enforcement and X-Magma-* CU/USDt transparency receipt.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'User prompt to send to the Magma QVAC model.',
        },
        system: {
          type: 'string',
          description: 'Optional system instruction.',
        },
        model: {
          type: 'string',
          description:
            'Optional model ID or alias (default: GEMMA4_4B_MULTIMODAL_Q4_K_M / gemma4-4b; Tether QVAC Psy: medpsy-4b, translatepsy-4b, visionpsy-nano; Next-Gen & Qwen: qwen3.5-9b, QWEN3_8B_INST_Q4_K_M / qwen3-8b, QWEN3_4B_INST_Q4_K_M, QWEN3_600M_INST_Q4). Requests for unavailable Class L/XL models (gemma4-31b, qwen3.8-27b, qwen3.8-177b) return HTTP 503 (Anti-Model-Downgrade).',
        },
        reasoning_effort: {
          type: 'string',
          enum: ['low', 'high'],
          description:
            'Thinking sublevel: "low" for Fast (/no_think, 1-2s) or "high" for Deep Thinking (/think).',
        },
        max_tokens: {
          type: 'integer',
          minimum: 1,
          description: 'Optional maximum completion tokens.',
        },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
  {
    name: 'magma_check_balances_and_vault',
    description:
      'Queries on-chain MockUSDT/USDt balances across Magma roles, Worker Vault redeemable earnings, Auto-Stake status, and Delegated Staker yield/unbonding state.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'magma_run_spot_check',
    description:
      'Triggers an on-demand Anti-Sybil / Anti-Model-Downgrade spot-check on a Magma P2P worker peer.',
    inputSchema: {
      type: 'object',
      properties: {
        worker_id: {
          type: 'string',
          description: 'Optional EVM wallet address of the target worker peer (defaults to local primary worker).',
        },
        model_class: {
          type: 'string',
          description: 'Optional expected hardware model class (e.g. LaptopGpu, EdgeFast, Workstation).',
        },
      },
      additionalProperties: false,
    },
  },
]);

function toolTextResult(payload, isError = false) {
  const result = {
    content: [
      {
        type: 'text',
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
  if (isError) result.isError = true;
  return result;
}

async function fetchJsonSafe(fetchImpl, url, opts = {}) {
  const res = await fetchImpl(url, opts);
  const rawText = await res.text();
  let data;
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = { raw: rawText };
  }
  const headersObj = {};
  if (res.headers && typeof res.headers.forEach === 'function') {
    res.headers.forEach((v, k) => {
      headersObj[k.toLowerCase()] = v;
    });
  }
  return { ok: res.ok, status: res.status, data, headers: headersObj };
}

function formatConnectionError(consoleUrl, err) {
  const rawMsg = err?.cause?.code || err?.code || err?.message || String(err);
  return toolTextResult(
    {
      error: 'Unable to reach Magma Console server',
      console_url: consoleUrl,
      details: String(rawMsg),
      hint: 'Start Magma Console locally via `scripts/start-magma.ps1` (Anvil), `scripts/start-sepolia.ps1` (Sepolia WDK), or `scripts/start-arbitrum-sepolia.ps1` (Arbitrum Sepolia Gasless), or set MAGMA_CONSOLE_URL to your remote Trust Node.',
    },
    true
  );
}

async function executeMcpTool(name, args = {}, { consoleUrl, fetchImpl }) {
  const base = String(consoleUrl || 'http://127.0.0.1:7710').replace(/\/+$/, '');

  try {
    if (name === 'magma_get_network_status') {
      const [healthRes, walletRes, peersRes] = await Promise.allSettled([
        fetchJsonSafe(fetchImpl, `${base}/health`),
        fetchJsonSafe(fetchImpl, `${base}/wallet/wdk`),
        fetchJsonSafe(fetchImpl, `${base}/p2p/peers`),
      ]);

      const allRejected = [healthRes, walletRes, peersRes].every((r) => r.status === 'rejected');
      if (allRejected) {
        return formatConnectionError(base, healthRes.reason);
      }

      return toolTextResult({
        console_url: base,
        health: healthRes.status === 'fulfilled' ? healthRes.value.data : { error: String(healthRes.reason?.message || healthRes.reason) },
        wallet: walletRes.status === 'fulfilled' ? walletRes.value.data : { error: String(walletRes.reason?.message || walletRes.reason) },
        p2p_mesh: peersRes.status === 'fulfilled' ? peersRes.value.data : { error: String(peersRes.reason?.message || peersRes.reason) },
      });
    }

    if (name === 'magma_list_models') {
      let modelsCall = await fetchJsonSafe(fetchImpl, `${base}/v1/models`, {
        headers: { 'X-Magma-Surface': 'app' },
      });
      if (!modelsCall.ok) {
        modelsCall = await fetchJsonSafe(fetchImpl, `${base}/models`);
      }
      const workersCall = await fetchJsonSafe(fetchImpl, `${base}/workers`);

      return toolTextResult({
        models_endpoint_status: modelsCall.status,
        models: modelsCall.data,
        workers: workersCall.ok ? workersCall.data : [],
      });
    }

    if (name === 'magma_run_inference') {
      const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : '';
      if (!prompt) {
        return toolTextResult({ error: 'Argument `prompt` is required and must be a non-empty string.' }, true);
      }

      const messages = [];
      if (typeof args.system === 'string' && args.system.trim()) {
        messages.push({ role: 'system', content: args.system.trim() });
      }
      messages.push({ role: 'user', content: prompt });

      const reqBody = {
        model: args.model || 'magma-default',
        messages,
        stream: false,
        reasoning_effort: args.reasoning_effort === 'high' ? 'high' : 'low',
      };
      if (args.max_tokens !== undefined) {
        reqBody.max_tokens = Number(args.max_tokens);
      }

      const res = await fetchJsonSafe(fetchImpl, `${base}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Magma-Surface': 'app',
        },
        body: JSON.stringify(reqBody),
      });

      const magmaHeaders = {
        'X-Magma-Model-Class': res.headers['x-magma-model-class'] || '',
        'X-Magma-Thinking-Mode': res.headers['x-magma-thinking-mode'] || '',
        'X-Magma-CU-Used': res.headers['x-magma-cu-used'] || '',
        'X-Magma-Estimated-USDt': res.headers['x-magma-estimated-usdt'] || '',
        'X-Magma-Anti-Downgrade': res.headers['x-magma-anti-downgrade'] || '',
        'X-Magma-Worker-Id': res.headers['x-magma-worker-id'] || '',
        'X-Magma-Profile': res.headers['x-magma-profile'] || '',
      };

      if (!res.ok) {
        return toolTextResult(
          {
            http_status: res.status,
            error: res.data?.error || res.data,
            magma_headers: magmaHeaders,
          },
          true
        );
      }

      const replyText = res.data?.choices?.[0]?.message?.content || '';
      return toolTextResult({
        model: res.data?.model || reqBody.model,
        content: replyText,
        usage: res.data?.usage || null,
        magma_receipt: res.data?.magma_receipt || magmaHeaders,
        magma_headers: magmaHeaders,
      });
    }

    if (name === 'magma_check_balances_and_vault') {
      const [balRes, stakeRes] = await Promise.allSettled([
        fetchJsonSafe(fetchImpl, `${base}/balances`),
        fetchJsonSafe(fetchImpl, `${base}/stake/info`, { headers: { 'X-Magma-Surface': 'stake' } }),
      ]);

      if (balRes.status === 'rejected' && stakeRes.status === 'rejected') {
        return formatConnectionError(base, balRes.reason);
      }

      return toolTextResult({
        balances_and_worker_vault: balRes.status === 'fulfilled' ? balRes.value.data : { error: String(balRes.reason?.message || balRes.reason) },
        staking_portal: stakeRes.status === 'fulfilled' ? stakeRes.value.data : { error: String(stakeRes.reason?.message || stakeRes.reason) },
      });
    }

    if (name === 'magma_run_spot_check') {
      const payload = {};
      if (args?.worker_id) payload.worker = String(args.worker_id);
      if (args?.model_class) payload.expected_class = String(args.model_class);

      const res = await fetchJsonSafe(fetchImpl, `${base}/p2p/spot-check`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Magma-Surface': 'operator',
        },
        body: JSON.stringify(payload),
      });

      return toolTextResult(
        {
          http_status: res.status,
          result: res.data,
        },
        !res.ok
      );
    }

    return toolTextResult({ error: `Unknown Magma MCP tool: ${name}` }, true);
  } catch (err) {
    return formatConnectionError(base, err);
  }
}

/**
 * Pure JSON-RPC 2.0 MCP handler usable over both Stdio and Streamable HTTP (`POST /mcp`).
 * Returns `null` for notifications (no JSON-RPC response expected).
 */
export async function handleMcpRequest(
  msg,
  {
    consoleUrl = process.env.MAGMA_CONSOLE_URL || 'http://127.0.0.1:7710',
    fetchImpl = globalThis.fetch,
  } = {}
) {
  if (!msg || typeof msg !== 'object') {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request object' },
    };
  }

  const { id, method, params = {} } = msg;

  // Notifications have no `id` and MUST NOT return a JSON-RPC payload
  if (method === 'notifications/initialized' || (typeof method === 'string' && method.startsWith('notifications/') && id === undefined)) {
    return null;
  }

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id: id ?? null,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: MCP_SERVER_INFO,
      },
    };
  }

  if (method === 'ping') {
    return {
      jsonrpc: '2.0',
      id: id ?? null,
      result: {},
    };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id: id ?? null,
      result: {
        tools: MCP_TOOLS,
      },
    };
  }

  if (method === 'tools/call') {
    const toolName = params?.name;
    const toolArgs = params?.arguments || {};
    const result = await executeMcpTool(toolName, toolArgs, { consoleUrl, fetchImpl });
    return {
      jsonrpc: '2.0',
      id: id ?? null,
      result,
    };
  }

  if (id === undefined) {
    return null;
  }

  return {
    jsonrpc: '2.0',
    id,
    error: {
      code: -32601,
      message: `Method not found: ${String(method || '')}`,
    },
  };
}

// Dual-transport CLI entrypoint: Stdio JSON-RPC 2.0 loop
const __filename = fileURLToPath(import.meta.url);
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  const consoleUrl = process.env.MAGMA_CONSOLE_URL || 'http://127.0.0.1:7710';
  process.stderr.write(`[magma-compute-mcp] Stdio MCP server v${MCP_SERVER_INFO.version} ready (target=${consoleUrl})\n`);

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      const errResp = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: `Parse error: ${err?.message || String(err)}` },
      };
      process.stdout.write(`${JSON.stringify(errResp)}\n`);
      return;
    }

    try {
      const resp = await handleMcpRequest(parsed, { consoleUrl });
      if (resp !== null && resp !== undefined) {
        process.stdout.write(`${JSON.stringify(resp)}\n`);
      }
    } catch (err) {
      process.stderr.write(`[magma-compute-mcp] Unhandled error: ${err?.message || String(err)}\n`);
      if (parsed && parsed.id !== undefined) {
        process.stdout.write(
          `${JSON.stringify({
            jsonrpc: '2.0',
            id: parsed.id,
            error: { code: -32603, message: err?.message || 'Internal error' },
          })}\n`
        );
      }
    }
  });
}
