import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { getAiProviderStatus, runAiAgent, AgentRequestBody } from './server/aiAgent.ts';
import { clearTable, insertRecords, listTables, queryRecords } from './server/dbStore.ts';
import {
  clearEchoPayloads,
  listEchoPayloads,
  publishMqttMessage,
  recordEchoPayload,
  validateSafeExternalUrl,
} from './server/ingestRelay.ts';

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'serial=*');
    next();
  });

  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  // --- AI Engineering Agent (OpenAI-Compatible Primary -> Gemini Fallback) ---
  app.get('/api/ai/status', (_req, res) => {
    res.json(getAiProviderStatus());
  });

  app.post('/api/ai/agent', async (req, res) => {
    try {
      const body = req.body as AgentRequestBody;
      if (!body || typeof body.prompt !== 'string' || !body.prompt.trim()) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }
      const result = await runAiAgent(body);
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'AI agent failed.';
      console.error('AI Agent Error:', err);
      res.status(500).json({ error: message });
    }
  });

  // --- Direct DB Ingest Endpoints ---
  app.post('/api/ingest/db', (req, res) => {
    try {
      const { table, records, batchId, source } = req.body as {
        table?: string;
        records?: unknown;
        batchId?: string;
        source?: string;
      };
      if (!table) {
        res.status(400).json({ error: 'Target table name is required.' });
        return;
      }
      const list = Array.isArray(records) ? records : records ? [records] : [];
      if (list.length === 0) {
        res.status(400).json({ error: 'At least one record is required.' });
        return;
      }
      const sanitized = list.filter(
        (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item)
      );
      const outcome = insertRecords(table, sanitized, { batchId, source });
      res.json({ ok: true, table, ...outcome });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'DB ingest failed.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/ingest/db/tables', (_req, res) => {
    res.json({ tables: listTables() });
  });

  app.get('/api/ingest/db/records', (req, res) => {
    const table = typeof req.query.table === 'string' ? req.query.table : '';
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 150;
    const records = queryRecords(table, Number.isFinite(limit) ? limit : 150);
    res.json({ table, records });
  });

  app.delete('/api/ingest/db/records', (req, res) => {
    const table = typeof req.query.table === 'string' ? req.query.table : '';
    const cleared = clearTable(table);
    res.json({ ok: cleared });
  });

  // --- HTTP Webhook Echo Sink (Safe Built-in Test Target) ---
  app.post('/api/ingest/echo', (req, res) => {
    const headerMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string' && !k.toLowerCase().includes('cookie') && !k.toLowerCase().includes('authorization')) {
        headerMap[k] = v;
      }
    }
    const entry = recordEchoPayload(req.method, headerMap, req.body);
    res.json({ ok: true, id: entry.id, receivedAt: entry.receivedAt });
  });

  app.get('/api/ingest/echo', (_req, res) => {
    res.json({ entries: listEchoPayloads() });
  });

  app.delete('/api/ingest/echo', (_req, res) => {
    clearEchoPayloads();
    res.json({ ok: true });
  });

  // --- External HTTP API Relay (SSRF-Protected) ---
  app.post('/api/ingest/http', async (req, res) => {
    const started = Date.now();
    try {
      const { url, method, headers, payload, useLocalEcho } = req.body as {
        url?: string;
        method?: string;
        headers?: Record<string, string>;
        payload?: unknown;
        useLocalEcho?: boolean;
      };

      if (useLocalEcho) {
        const entry = recordEchoPayload(method || 'POST', headers || {}, payload);
        res.json({
          ok: true,
          status: 200,
          latencyMs: Date.now() - started,
          target: 'Local Webhook Echo Sink',
          echoId: entry.id,
        });
        return;
      }

      if (!url || typeof url !== 'string') {
        res.status(400).json({ error: 'Target URL is required.' });
        return;
      }

      const safeUrl = await validateSafeExternalUrl(url, ['http:', 'https:']);
      const allowedMethod = ['POST', 'PUT', 'PATCH'].includes((method || 'POST').toUpperCase())
        ? (method || 'POST').toUpperCase()
        : 'POST';

      const cleanHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (headers && typeof headers === 'object') {
        for (const [k, v] of Object.entries(headers)) {
          if (typeof v === 'string' && /^[a-zA-Z0-9-]+$/.test(k)) {
            cleanHeaders[k] = v;
          }
        }
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const upstream = await fetch(safeUrl.toString(), {
          method: allowedMethod,
          headers: cleanHeaders,
          body: JSON.stringify(payload),
          signal: controller.signal,
          redirect: 'manual',
        });
        const responseText = await upstream.text();
        res.status(upstream.ok ? 200 : 502).json({
          ok: upstream.ok,
          status: upstream.status,
          latencyMs: Date.now() - started,
          responsePreview: responseText.slice(0, 400),
        });
      } finally {
        clearTimeout(timeout);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'HTTP relay failed.';
      res.status(400).json({ ok: false, error: message, latencyMs: Date.now() - started });
    }
  });

  // --- MQTT Streaming Publish Relay (SSRF-Protected) ---
  app.post('/api/ingest/mqtt', async (req, res) => {
    try {
      const { brokerUrl, topic, payload, qos, retain } = req.body as {
        brokerUrl?: string;
        topic?: string;
        payload?: unknown;
        qos?: 0 | 1 | 2;
        retain?: boolean;
      };
      if (!brokerUrl || !topic) {
        res.status(400).json({ error: 'brokerUrl and topic are required.' });
        return;
      }
      const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
      const safeQos: 0 | 1 | 2 = qos === 1 || qos === 2 ? qos : 0;
      const result = await publishMqttMessage({
        brokerUrl,
        topic,
        payload: serialized,
        qos: safeQos,
        retain,
      });
      res.json({ ok: true, topic, ...result });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'MQTT publish failed.';
      res.status(400).json({ ok: false, error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SerialRouter server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SerialRouter server:', err);
  process.exit(1);
});
