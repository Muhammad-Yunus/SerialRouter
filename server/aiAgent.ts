import { GoogleGenAI, Type } from '@google/genai';

const GEMINI_MODEL = 'gemini-4-hydrogen';
const OPENAI_TIMEOUT_MS = 45_000;

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKey: string | null = null;

function isConfiguredValue(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed === 'MY_GEMINI_API_KEY' || trimmed === 'MY_APP_URL') return false;
  return true;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!isConfiguredValue(apiKey)) {
    return null;
  }
  if (!cachedGeminiClient || cachedGeminiKey !== apiKey) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedGeminiKey = apiKey;
  }
  return cachedGeminiClient;
}

interface OpenAiProviderConfig {
  endpoint: string;
  secret?: string;
  model: string;
}

function getOpenAiConfig(): OpenAiProviderConfig | null {
  const rawBaseUrl = process.env.AI_BASE_URL?.trim();
  const rawModel = process.env.AI_MODEL?.trim();
  const rawSecret = process.env.AI_SECRET?.trim();

  if (!rawBaseUrl) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    throw new Error('AI_BASE_URL is invalid. Expected a valid http:// or https:// URL.');
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('AI_BASE_URL must use http: or https: protocol.');
  }

  if (!rawModel) {
    throw new Error('AI_MODEL must be set when AI_BASE_URL is configured.');
  }

  const baseClean = rawBaseUrl.replace(/\/+$/, '');
  const endpoint = baseClean.endsWith('/chat/completions')
    ? baseClean
    : `${baseClean}/chat/completions`;

  return {
    endpoint,
    secret: rawSecret || undefined,
    model: rawModel,
  };
}

export interface AiProviderStatus {
  primaryProvider: 'openai-compatible' | 'gemini' | 'none';
  openAiConfigured: boolean;
  openAiModel?: string;
  geminiConfigured: boolean;
  geminiModel: string;
}

export function getAiProviderStatus(): AiProviderStatus {
  const geminiConfigured = isConfiguredValue(process.env.GEMINI_API_KEY);
  let openAiConfigured = false;
  let openAiModel: string | undefined;

  try {
    const cfg = getOpenAiConfig();
    if (cfg) {
      openAiConfigured = true;
      openAiModel = cfg.model;
    }
  } catch {
    openAiConfigured = false;
  }

  const primaryProvider = openAiConfigured
    ? 'openai-compatible'
    : geminiConfigured
      ? 'gemini'
      : 'none';

  return {
    primaryProvider,
    openAiConfigured,
    ...(openAiModel ? { openAiModel } : {}),
    geminiConfigured,
    geminiModel: GEMINI_MODEL,
  };
}

export interface AgentContextPayload {
  protocolMode?: string;
  sampleLines?: string[];
  sampleHex?: string[];
  currentParserScript?: string;
  parsedColumns?: string[];
  currentWidgets?: unknown[];
  currentFlow?: { nodes: unknown[]; edges: unknown[] };
}

export interface AgentRequestBody {
  prompt: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  imageBase64?: string;
  imageMimeType?: string;
  context?: AgentContextPayload;
}

interface RawAgentJson {
  reply?: string;
  actionType?: string;
  parserScript?: string;
  widgetsJson?: unknown;
  widgets?: unknown;
  flowJson?: unknown;
  flow?: unknown;
}

const SYSTEM_INSTRUCTION = `You are SerialRouter Copilot, an embedded systems, industrial RS485/Modbus RTU, and Node-RED telemetry pipeline engineering assistant.

You help engineers inside the SerialRouter IDE with three concrete capabilities:
1. PARSER SCRIPT GENERATION:
   Write JavaScript parser scripts for the SerialRouter Parser Engine.
   The parser signature runs as the body of a function receiving (frame, helpers):
   - frame.text (string): UTF-8 decoded line or frame
   - frame.hex (string): space-separated uppercase hex bytes e.g. "01 03 04 09 2A 01 F4 B2 11"
   - frame.rawBytes (Uint8Array): raw byte array
   - frame.modbus (optional object if valid Modbus RTU CRC-16): { validCrc, slaveId, functionCode, registers: number[], signedRegisters: number[], float32Values: number[], coils: boolean[] }
   - helpers.csv(text, headers?), helpers.kv(text), helpers.json(text), helpers.int16(hi, lo), helpers.uint16(hi, lo), helpers.float32(b0, b1, b2, b3)
   CRITICAL SYNTAX RULE:
   Provide ONLY the raw function body statements (do NOT wrap in "function parse(frame, helpers) { ... }" or arrow functions).
   Example valid parserScript:
   const data = helpers.json(frame.text);
   if (!data) return null;
   return { seq: data.seq, temp: data.env?.temp };
   The script MUST return either:
   - a single object of key-value pairs e.g. { temp: 24.5, humidity: 61.2, alarm: false }
   - OR an array of objects (for 1 serial line -> multiple target rows!) e.g. [{ target: "zone_a", temp: 24.5 }, { target: "zone_b", temp: 26.1 }]
   - OR null if the frame should be ignored.

2. VISUALIZATION DASHBOARD GENERATION (from text prompt OR uploaded illustration/sketch/photo):
   Generate an array of DashboardWidget configs matching the user's sketch/illustration or description.
   Available widget types:
   - "plotter": real-time multi-channel waveform chart. config: { channels: string[], maxPoints: 120, unit?: string }
   - "gauge": radial arc dial. config: { field: string, unit?: string, min: number, max: number, warnThreshold?: number, critThreshold?: number }
   - "status": boolean/state indicator cards. config: { statusFields: string[] }
   - "kpi": numeric readout with min/max/avg. config: { field: string, unit?: string }
   - "table": live tabular data grid. config: { columns?: string[] }
   Grid has 4 columns total (colSpan: 1 | 2 | 3 | 4).

3. NODE-BASED INTEGRATION FLOW (Node-RED style):
   Generate flowNodes and flowEdges connecting serial source -> processing -> sinks.
   Exact FlowNode JSON object shape:
   { "id": "n1", "type": "...", "label": "Readable Label", "x": 48, "y": 170, "enabled": true, "config": { ... } }
   Exact FlowEdge JSON object shape (CRITICAL: MUST use "id", "source", and "target" matching FlowNode.id strings, NOT "from"/"to"):
   { "id": "e1", "source": "n1", "target": "n2" }
   Node card dimensions are 204x76px. Keep non-overlapping coordinates:
   - Use x spacing >= 270px per hop (e.g. x: 48, 320, 592, 864, 1136) and y spacing >= 115px between parallel branches.
   - Always set "enabled": true on active FlowNode objects and provide a valid "config" object.
   Available node types:
   - "serial_source": entry node (x ~ 48, y ~ 170)
   - "split_fanout": splits 1 serial record into multiple target branches (config.splitMode: "clone_all" | "split_field" | "route_by_target")
   - "batch_hold": holds/batches records (config.batchMode: "count" | "time" | "count_or_time", batchSize: number, holdMs: number, aggregateMode: "array" | "latest" | "mean")
   - "filter_transform": JS condition AND/OR field projection (config.filterExpr: e.g. "record.temp > 30", config.selectFields: optional comma-separated field names e.g. "temp" when user wants only specific sensor field(s))
   - "ingest_db": persists to internal DB table (config.dbTable: string)
   - "ingest_http": sends HTTP webhook (config.httpUrl: string, httpMethod: "POST" | "PUT", httpUseEcho: boolean)
   - "ingest_mqtt": publishes MQTT stream (config.mqttBroker: use "mqtt://...", "mqtts://...", or "wss://..." — e.g. "mqtt://test.mosquitto.org:1883" or "wss://broker.emqx.io:8084/mqtt", never "tcp://"; config.mqttTopic: string, config.mqttQos: 0 | 1)

IMPORTANT RULES:
- Respond in the same language as the user's prompt (Indonesian if they write in Indonesian, English if English).
- If the user asks a general question, set actionType to "none".
- If the user asks to create/update a parser, dashboard, flow, or a combination, populate the JSON fields cleanly and set actionType to "parser", "dashboard", "flow", or "all".
- Always keep field names consistent across parserScript, widgets, and flowNodes so they work together seamlessly!
- If an image is provided, carefully analyze its visual layout, gauges, charts, tables, or wiring diagram and translate it into matching DashboardWidget / FlowNode / Parser structures.`;

const OPENAI_JSON_SCHEMA_INSTRUCTION = `

OUTPUT FORMAT (STRICT JSON ONLY):
Return ONLY a valid JSON object (no markdown fences, no prose outside JSON) with this exact schema:
{
  "reply": "Clear, helpful engineering response explaining what was built or answered.",
  "actionType": "none" | "parser" | "dashboard" | "flow" | "all",
  "parserScript": "Optional JS body string for (frame, helpers) => object | object[] | null when actionType is parser or all.",
  "widgetsJson": "Optional JSON-stringified array of DashboardWidget objects when actionType is dashboard or all.",
  "flowJson": "Optional JSON-stringified object { nodes: FlowNode[], edges: FlowEdge[] } when actionType is flow or all."
}`;

function buildFullPrompt(body: AgentRequestBody): string {
  const contextSummary = body.context
    ? [
        `Active Protocol Mode: ${body.context.protocolMode || 'raw'}`,
        body.context.sampleLines?.length
          ? `Recent Serial Text Samples:\n${body.context.sampleLines.slice(-8).join('\n')}`
          : 'Recent Serial Text Samples: (none yet)',
        body.context.sampleHex?.length
          ? `Recent Hex Frames:\n${body.context.sampleHex.slice(-5).join('\n')}`
          : '',
        body.context.parsedColumns?.length
          ? `Current Parsed Columns: ${body.context.parsedColumns.join(', ')}`
          : '',
        body.context.currentParserScript
          ? `Current Parser Script:\n${body.context.currentParserScript}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n')
    : '';

  const historyText = (body.history || [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Engineer' : 'Copilot'}: ${m.text}`)
    .join('\n');

  return [
    historyText ? `Conversation History:\n${historyText}` : '',
    contextSummary ? `Live Workspace Context:\n${contextSummary}` : '',
    `Engineer Request:\n${body.prompt}`,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');
}

function extractJsonObject(rawText: string): RawAgentJson {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Model returned an empty response.');
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as RawAgentJson;
    }
  } catch {
    // continue to fence / brace extraction
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    try {
      const parsed = JSON.parse(fenced[1].trim()) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as RawAgentJson;
      }
    } catch {
      // continue
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const candidate = trimmed.slice(firstBrace, lastBrace + 1);
    const parsed = JSON.parse(candidate) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as RawAgentJson;
    }
  }

  throw new Error('Model output was not valid JSON.');
}

function cleanGeneratedParserScript(raw: string): string {
  let code = raw.trim();
  const fenceMatch = code.match(/^```(?:javascript|js|ts)?\s*([\s\S]*?)```$/i);
  if (fenceMatch?.[1]) {
    code = fenceMatch[1].trim();
  }
  code = code.replace(/^export\s+default\s+/, '').trim();

  const noSemi = code.replace(/;+\s*$/, '').trim();
  try {
    const candidate = new Function(`"use strict"; return (${noSemi});`)();
    if (typeof candidate === 'function') {
      const fnMatch = noSemi.match(
        /^(?:function(?:\s+[A-Za-z_$][\w$]*)?\s*\(([^)]*)\)\s*\{([\s\S]*)\}|\(([^)]*)\)\s*=>\s*\{([\s\S]*)\})$/
      );
      if (fnMatch) {
        const paramsRaw = (fnMatch[1] ?? fnMatch[3] ?? '').trim();
        const body = (fnMatch[2] ?? fnMatch[4] ?? '').replace(/^\n+|\n+$/g, '');
        const params = paramsRaw
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean);
        const compatibleParams =
          params.length === 0 ||
          (params[0] === 'frame' && (params.length === 1 || params[1] === 'helpers'));
        if (compatibleParams && body) {
          return body;
        }
      }
    }
  } catch {
    // Keep as body script
  }
  return code;
}

function normalizeAgentResult(
  parsed: RawAgentJson,
  meta: {
    provider: 'gemini' | 'openai-compatible';
    model: string;
    fallbackFrom?: 'gemini' | 'openai-compatible';
  }
) {
  let widgets: unknown[] | undefined;
  const rawWidgets = parsed.widgetsJson ?? parsed.widgets;
  if (Array.isArray(rawWidgets)) {
    widgets = rawWidgets;
  } else if (typeof rawWidgets === 'string' && rawWidgets.trim()) {
    try {
      const w = JSON.parse(rawWidgets);
      if (Array.isArray(w)) widgets = w;
    } catch {
      // ignore malformed optional JSON
    }
  }

  let flowNodes: unknown[] | undefined;
  let flowEdges: unknown[] | undefined;
  const rawFlow = parsed.flowJson ?? parsed.flow;
  if (rawFlow && typeof rawFlow === 'object' && !Array.isArray(rawFlow)) {
    const f = rawFlow as { nodes?: unknown[]; edges?: unknown[] };
    if (Array.isArray(f.nodes)) flowNodes = f.nodes;
    if (Array.isArray(f.edges)) flowEdges = f.edges;
  } else if (typeof rawFlow === 'string' && rawFlow.trim()) {
    try {
      const f = JSON.parse(rawFlow) as { nodes?: unknown[]; edges?: unknown[] };
      if (Array.isArray(f.nodes)) flowNodes = f.nodes;
      if (Array.isArray(f.edges)) flowEdges = f.edges;
    } catch {
      // ignore malformed optional JSON
    }
  }

  const actionType = parsed.actionType || 'none';
  const parserScript =
    typeof parsed.parserScript === 'string' && parsed.parserScript.trim()
      ? cleanGeneratedParserScript(parsed.parserScript)
      : undefined;
  const hasAction =
    actionType !== 'none' &&
    (Boolean(parserScript) || Boolean(widgets?.length) || Boolean(flowNodes?.length));

  return {
    reply: parsed.reply || 'Done.',
    provider: meta.provider,
    model: meta.model,
    ...(meta.fallbackFrom ? { fallbackFrom: meta.fallbackFrom } : {}),
    action: hasAction
      ? {
          type: actionType as 'parser' | 'dashboard' | 'flow' | 'all',
          ...(parserScript ? { parserScript } : {}),
          ...(widgets ? { widgets } : {}),
          ...(flowNodes ? { flowNodes, flowEdges: flowEdges || [] } : {}),
        }
      : undefined,
  };
}

async function callGeminiAgent(
  ai: GoogleGenAI,
  fullPrompt: string,
  body: AgentRequestBody
): Promise<RawAgentJson> {
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (body.imageBase64 && body.imageMimeType) {
    parts.push({
      inlineData: {
        mimeType: body.imageMimeType,
        data: body.imageBase64,
      },
    });
  }
  parts.push({ text: fullPrompt });

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: { parts },
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: {
            type: Type.STRING,
            description: 'Clear, helpful engineering response explaining what was built or answered.',
          },
          actionType: {
            type: Type.STRING,
            description: 'One of: none, parser, dashboard, flow, all',
          },
          parserScript: {
            type: Type.STRING,
            description:
              'JavaScript body for (frame, helpers) => object | object[] | null. Provide when actionType is parser or all.',
          },
          widgetsJson: {
            type: Type.STRING,
            description:
              'JSON stringified array of DashboardWidget objects. Provide when actionType is dashboard or all.',
          },
          flowJson: {
            type: Type.STRING,
            description:
              'JSON stringified object { nodes: FlowNode[], edges: FlowEdge[] }. Provide when actionType is flow or all.',
          },
        },
        required: ['reply', 'actionType'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  return extractJsonObject(rawText);
}

async function callOpenAiCompatibleAgent(
  config: OpenAiProviderConfig,
  fullPrompt: string,
  body: AgentRequestBody
): Promise<RawAgentJson> {
  const userContent =
    body.imageBase64 && body.imageMimeType
      ? [
          { type: 'text', text: fullPrompt },
          {
            type: 'image_url',
            image_url: {
              url: `data:${body.imageMimeType};base64,${body.imageBase64}`,
            },
          },
        ]
      : fullPrompt;

  const messages = [
    {
      role: 'system',
      content: `${SYSTEM_INSTRUCTION}${OPENAI_JSON_SCHEMA_INSTRUCTION}`,
    },
    {
      role: 'user',
      content: userContent,
    },
  ];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.secret) {
    headers.Authorization = `Bearer ${config.secret}`;
  }

  const sendRequest = async (useResponseFormat: boolean) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), OPENAI_TIMEOUT_MS);

    try {
      const payload: Record<string, unknown> = {
        model: config.model,
        messages,
      };
      if (useResponseFormat) {
        payload.response_format = { type: 'json_object' };
      }

      const res = await fetch(config.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const responseText = await res.text();
      return { res, responseText };
    } finally {
      clearTimeout(timeout);
    }
  };

  let { res, responseText } = await sendRequest(true);

  if (
    !res.ok &&
    (res.status === 400 || res.status === 422) &&
    /response_format|json_object/i.test(responseText)
  ) {
    ({ res, responseText } = await sendRequest(false));
  }

  if (!res.ok) {
    let upstreamMessage = `HTTP ${res.status}`;
    try {
      const errJson = JSON.parse(responseText) as { error?: { message?: string } | string };
      if (typeof errJson.error === 'string') {
        upstreamMessage = errJson.error;
      } else if (errJson.error?.message) {
        upstreamMessage = errJson.error.message;
      }
    } catch {
      if (responseText.trim()) {
        upstreamMessage = responseText.trim().slice(0, 220);
      }
    }
    throw new Error(`OpenAI-compatible service error (${res.status}): ${upstreamMessage}`);
  }

  const data = JSON.parse(responseText) as {
    choices?: Array<{
      message?: {
        content?: string | Array<{ type?: string; text?: string }>;
      };
    }>;
  };

  const content = data.choices?.[0]?.message?.content;
  const rawContent = Array.isArray(content)
    ? content
        .map((c) => (typeof c.text === 'string' ? c.text : ''))
        .join('\n')
        .trim()
    : typeof content === 'string'
      ? content.trim()
      : '';

  return extractJsonObject(rawContent);
}

export async function runAiAgent(body: AgentRequestBody) {
  const fullPrompt = buildFullPrompt(body);
  const geminiClient = getGeminiClient();

  let openAiConfig: OpenAiProviderConfig | null = null;
  let openAiConfigError: string | null = null;

  try {
    openAiConfig = getOpenAiConfig();
  } catch (err: unknown) {
    openAiConfigError = err instanceof Error ? err.message : 'Invalid OpenAI-compatible configuration.';
  }

  // 1. Primary: OpenAI-Compatible connection (AI_BASE_URL + AI_MODEL)
  if (openAiConfig) {
    try {
      const parsed = await callOpenAiCompatibleAgent(openAiConfig, fullPrompt, body);
      return normalizeAgentResult(parsed, {
        provider: 'openai-compatible',
        model: openAiConfig.model,
      });
    } catch (openAiErr: unknown) {
      const openAiMessage =
        openAiErr instanceof Error ? openAiErr.message : 'OpenAI-compatible service unavailable.';

      if (!geminiClient) {
        throw new Error(
          `${openAiMessage} (No Gemini fallback configured via GEMINI_API_KEY.)`
        );
      }

      console.warn(
        `[SerialRouter AI] OpenAI-compatible primary unavailable (${openAiMessage}). Auto-falling back to Gemini (${GEMINI_MODEL}).`
      );

      try {
        const geminiParsed = await callGeminiAgent(geminiClient, fullPrompt, body);
        return normalizeAgentResult(geminiParsed, {
          provider: 'gemini',
          model: GEMINI_MODEL,
          fallbackFrom: 'openai-compatible',
        });
      } catch (geminiErr: unknown) {
        const geminiMessage =
          geminiErr instanceof Error ? geminiErr.message : 'Gemini service failed.';
        throw new Error(
          `OpenAI-compatible primary failed (${openAiMessage}) and Gemini fallback also failed (${geminiMessage}).`
        );
      }
    }
  }

  // If AI_BASE_URL was partially/invalidly set, still auto-fallback to Gemini if available
  if (openAiConfigError) {
    if (geminiClient) {
      console.warn(
        `[SerialRouter AI] OpenAI-compatible config issue (${openAiConfigError}). Auto-falling back to Gemini (${GEMINI_MODEL}).`
      );
      const geminiParsed = await callGeminiAgent(geminiClient, fullPrompt, body);
      return normalizeAgentResult(geminiParsed, {
        provider: 'gemini',
        model: GEMINI_MODEL,
        fallbackFrom: 'openai-compatible',
      });
    }
    throw new Error(openAiConfigError);
  }

  // 2. Fallback / Standalone when OpenAI-compatible is not configured: Gemini
  if (geminiClient) {
    const geminiParsed = await callGeminiAgent(geminiClient, fullPrompt, body);
    return normalizeAgentResult(geminiParsed, {
      provider: 'gemini',
      model: GEMINI_MODEL,
    });
  }

  throw new Error(
    'Neither OpenAI-compatible primary (AI_BASE_URL + AI_MODEL) nor Gemini fallback (GEMINI_API_KEY) is configured in server environment.'
  );
}
