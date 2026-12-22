/**
 * End-to-End Verification Suite for KZ-027 (Tether QVAC Grid Enterprise Backend Adapter)
 *
 * Verifies:
 *  1. `GET /v1/models` probe + Bearer auth forwarding to QVAC Grid
 *  2. `POST /v1/chat/completions` OpenAI SSE streaming (`data: {...}`, `usage`, `[DONE]`)
 *  3. Non-streaming `application/json` fallback compatibility
 *  4. `MAGMA_QVAC_GRID_MODEL_MAP` & `MAGMA_QVAC_GRID_MODEL_OVERRIDE` resolution
 *  5. Anti-Model-Downgrade VRAM gating: 8 GB RTX 3070 CANNOT claim 31B/177B, while
 *     H100 80 GB unlocks Class L (31B/27B) and 2xH100 160 GB unlocks Class XL (177B MoE)
 */
import assert from 'node:assert/strict';
import http from 'node:http';

import {
  parseOpenAiSseLine,
  probeQvacGridModels,
  resolveGridModelName,
  streamQvacGridCompletion,
} from './qvac-grid-adapter.mjs';
import { computeEligibleModelsForVram } from './magma-qvac-worker.mjs';

async function run() {
  // 1) Pure helpers & Anti-Model-Downgrade VRAM tier gating
  assert.equal(
    resolveGridModelName('GEMMA4_31B_MULTIMODAL_Q4_K_M', {
      modelMapJson: '{"GEMMA4_31B_MULTIMODAL_Q4_K_M":"gemma-4-31b-grid"}',
    }),
    'gemma-4-31b-grid'
  );
  assert.equal(
    resolveGridModelName('GEMMA4_31B_MULTIMODAL_Q4_K_M', { modelOverride: 'qvac-grid-default' }),
    'qvac-grid-default'
  );
  assert.deepEqual(parseOpenAiSseLine('data: [DONE]'), { done: true });

  const rtx3070 = computeEligibleModelsForVram(8192, 7600, 58, 78);
  assert.equal(rtx3070.maxClass, 'LaptopGpu');
  assert.equal(rtx3070.eligible.includes('GEMMA4_31B_MULTIMODAL_Q4_K_M'), false, '8 GB GPU must NEVER claim 31B Class L');
  assert.equal(rtx3070.eligible.includes('QWEN3_8_FLASH_NEXT_177B_MULTIMODAL_UD_Q4_K_XL_SHARD'), false);

  const h100 = computeEligibleModelsForVram(81920, 79000, 52, 78);
  assert.equal(h100.maxClass, 'Workstation');
  assert.equal(h100.eligible.includes('GEMMA4_31B_MULTIMODAL_Q4_K_M'), true, 'H100 80 GB must unlock 31B Class L');
  assert.equal(h100.eligible.includes('QWEN3_8_27B_MULTIMODAL_UD_Q4_K_XL'), true, 'H100 80 GB must unlock 27B Class L');
  assert.equal(h100.eligible.includes('QWEN3_8_FLASH_NEXT_177B_MULTIMODAL_UD_Q4_K_XL_SHARD'), false, 'Single H100 80 GB must NOT claim 177B MoE');

  const dualH100 = computeEligibleModelsForVram(163840, 158000, 55, 78);
  assert.equal(dualH100.maxClass, 'ClusterXL');
  assert.equal(dualH100.eligible.includes('QWEN3_8_FLASH_NEXT_177B_MULTIMODAL_UD_Q4_K_XL_SHARD'), true, '2xH100 / B300 must unlock 177B ClusterXL');

  // 2) Live Mock Tether QVAC Grid C++ OpenAI Server
  const expectedKey = 'grid-test-key-kz027';
  let mode = 'sse';
  const server = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${expectedKey}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Unauthorized grid key' } }));
      return;
    }
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          object: 'list',
          data: [{ id: 'GEMMA4_31B_MULTIMODAL_Q4_K_M' }, { id: 'QWEN3_8_27B_MULTIMODAL_UD_Q4_K_XL' }],
        })
      );
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      if (mode === 'json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'grid-json-1',
            choices: [{ index: 0, message: { role: 'assistant', content: 'QVAC Grid JSON OK' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 12, completion_tokens: 5 },
          })
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write('data: {"choices":[{"delta":{"content":"Tether "}}]}\n\n');
      res.write('data: {"choices":[{"delta":{"content":"QVAC Grid "}}]}\n\n');
      res.write('data: {"choices":[{"delta":{"content":"H100!"}}],"usage":{"prompt_tokens":20,"completion_tokens":8}}\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const gridUrl = `http://127.0.0.1:${server.address().port}`;

  // Probe models
  const probe = await probeQvacGridModels(gridUrl, { apiKey: expectedKey });
  assert.equal(probe.ok, true);
  assert.deepEqual(probe.models, ['GEMMA4_31B_MULTIMODAL_Q4_K_M', 'QWEN3_8_27B_MULTIMODAL_UD_Q4_K_XL']);

  // Stream SSE completion
  const chunks = [];
  const sseRes = await streamQvacGridCompletion({
    gridUrl,
    apiKey: expectedKey,
    modelId: 'GEMMA4_31B_MULTIMODAL_Q4_K_M',
    system: 'Test',
    prompt: 'Hello H100',
    maxTokens: 64,
    onDelta: (c) => chunks.push(c),
  });
  assert.equal(sseRes.content, 'Tether QVAC Grid H100!');
  assert.deepEqual(chunks, ['Tether ', 'QVAC Grid ', 'H100!']);
  assert.equal(sseRes.promptTokens, 20);
  assert.equal(sseRes.completionTokens, 8);
  assert.ok(sseRes.tokPerSec > 0);

  // Fallback JSON mode
  mode = 'json';
  const jsonChunks = [];
  const jsonRes = await streamQvacGridCompletion({
    gridUrl,
    apiKey: expectedKey,
    modelId: 'GEMMA4_31B_MULTIMODAL_Q4_K_M',
    prompt: 'Ping',
    maxTokens: 32,
    onDelta: (c) => jsonChunks.push(c),
  });
  assert.equal(jsonRes.content, 'QVAC Grid JSON OK');
  assert.deepEqual(jsonChunks, ['QVAC Grid JSON OK']);

  server.close();

  console.log(
    JSON.stringify(
      {
        ok: true,
        qvacGridModelMapAndOverride: 'PASS',
        antiDowngradeVramTiers_3070_H100_2xH100: 'PASS',
        qvacGridModelsProbeAndAuth: 'PASS',
        qvacGridSseStreamingAndUsage: 'PASS',
        qvacGridJsonFallback: 'PASS',
      },
      null,
      2
    )
  );
}

run().catch((err) => {
  console.error('[TEST-QVAC-GRID] FAILED:', err);
  process.exit(1);
});
