/**
 * Magma-QVAC Local Runtime Sidecar
 * Carica un modello reale tramite Tether @qvac/sdk v0.24.0 sulla GPU locale
 * ed espone GET /health e POST /chat su 127.0.0.1:11435 per i nodi Rust di Magma.
 */
import http from 'node:http';
import {
  QWEN3_600M_INST_Q4,
  calcTokens,
  close,
  completion,
  loadModel,
  unloadModel,
} from '@qvac/sdk';

const PORT = Number(process.env.MAGMA_QVAC_PORT || 11435);
const MODEL_LABEL = 'QWEN3_600M_INST_Q4 (Tether QVAC)';

let modelId = null;

async function initModel() {
  console.log(`[QVAC] Caricamento modello ${MODEL_LABEL}...`);
  modelId = await loadModel({
    modelSrc: QWEN3_600M_INST_Q4,
    modelConfig: { ctx_size: 4096 },
    onProgress: (p) => {
      if (p && typeof p.percentage === 'number') {
        const pct = p.percentage.toFixed(0);
        const dl = ((p.downloaded || 0) / 1e6).toFixed(1);
        const tot = ((p.total || 0) / 1e6).toFixed(1);
        if (Number(pct) % 20 === 0 || Number(pct) >= 100) {
          console.log(`[QVAC] Download ${pct}% (${dl}/${tot} MB)`);
        }
      }
    },
  });
  console.log(`[QVAC] Modello pronto: id=${modelId}`);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

async function countTokensSafe(text) {
  try {
    const res = await calcTokens({ modelId, text });
    if (typeof res === 'number') return res;
    if (res && typeof res.count === 'number') return res.count;
    if (res && typeof res.tokens === 'number') return res.tokens;
  } catch {
    // fallback approssimato se calcTokens restituisce struttura diversa
  }
  return Math.max(1, Math.ceil(text.length / 4));
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(modelId ? 200 : 503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(modelId ? `OK | model=${MODEL_LABEL} | id=${modelId}` : 'LOADING');
    return;
  }

  if (req.method === 'POST' && req.url === '/chat') {
    if (!modelId) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Model still loading');
      return;
    }

    try {
      const raw = await readBody(req);
      const { system = 'Sei un assistente AI conciso.', prompt = '' } = JSON.parse(raw || '{}');

      const history = [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ];

      const run = completion({
        modelId,
        history,
        stream: true,
        captureThinking: true,
      });

      for await (const _ev of run.events) {
        // consuma stream fino al completamento
      }
      const final = await run.final;
      const content = (final?.contentText || final?.raw?.fullText || '').trim();

      const promptTokens = await countTokensSafe(`${system}\n${prompt}`);
      const completionTokens = await countTokensSafe(content);
      const totalTokens = promptTokens + completionTokens;

      const payload = [
        `MODEL: ${MODEL_LABEL}`,
        `PROMPT_TOKENS: ${promptTokens}`,
        `COMPLETION_TOKENS: ${completionTokens}`,
        `TOTAL_TOKENS: ${totalTokens}`,
        `---CONTENT---`,
        content,
      ].join('\n');

      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': Buffer.byteLength(payload, 'utf8'),
      });
      res.end(payload);
    } catch (err) {
      console.error('[QVAC] Errore inferenza:', err);
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`ERROR: ${err?.message || err}`);
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

async function shutdown() {
  console.log('\n[QVAC] Arresto pulito...');
  server.close();
  if (modelId) {
    try {
      await unloadModel({ modelId, clearStorage: false });
    } catch {}
  }
  try {
    await close();
  } catch {}
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await initModel();
server.listen(PORT, '127.0.0.1', () => {
  console.log(`[QVAC] Sidecar HTTP in ascolto su http://127.0.0.1:${PORT}`);
});
