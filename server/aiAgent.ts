import { GoogleGenAI, Type } from '@google/genai';

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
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
   Available node types:
   - "serial_source": entry node (x ~ 60, y ~ 180)
   - "split_fanout": splits 1 serial record into multiple target branches (config.splitMode: "clone_all" | "split_field" | "route_by_target")
   - "batch_hold": holds/batches records (config.batchMode: "count" | "time" | "count_or_time", batchSize: number, holdMs: number, aggregateMode: "array" | "latest" | "mean")
   - "filter_transform": JS condition on record (config.filterExpr: e.g. "record.temp > 30")
   - "ingest_db": persists to internal DB table (config.dbTable: string)
   - "ingest_http": sends HTTP webhook (config.httpUrl: string, httpMethod: "POST" | "PUT", httpUseEcho: boolean)
   - "ingest_mqtt": publishes MQTT stream (config.mqttBroker: "wss://broker.emqx.io:8084/mqtt", config.mqttTopic: string, config.mqttQos: 0 | 1)

IMPORTANT RULES:
- Respond in the same language as the user's prompt (Indonesian if they write in Indonesian, English if English).
- If the user asks a general question, set actionType to "none".
- If the user asks to create/update a parser, dashboard, flow, or a combination, populate the JSON fields cleanly and set actionType to "parser", "dashboard", "flow", or "all".
- Always keep field names consistent across parserScript, widgets, and flowNodes so they work together seamlessly!
- If an image is provided, carefully analyze its visual layout, gauges, charts, tables, or wiring diagram and translate it into matching DashboardWidget / FlowNode / Parser structures.`;

export async function runAiAgent(body: AgentRequestBody) {
  const ai = getAiClient();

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

  const fullPrompt = [
    historyText ? `Conversation History:\n${historyText}` : '',
    contextSummary ? `Live Workspace Context:\n${contextSummary}` : '',
    `Engineer Request:\n${body.prompt}`,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');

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
    model: 'gemini-4-hydrogen',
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
            description: 'JavaScript body for (frame, helpers) => object | object[] | null. Provide when actionType is parser or all.',
          },
          widgetsJson: {
            type: Type.STRING,
            description: 'JSON stringified array of DashboardWidget objects. Provide when actionType is dashboard or all.',
          },
          flowJson: {
            type: Type.STRING,
            description: 'JSON stringified object { nodes: FlowNode[], edges: FlowEdge[] }. Provide when actionType is flow or all.',
          },
        },
        required: ['reply', 'actionType'],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as {
    reply?: string;
    actionType?: string;
    parserScript?: string;
    widgetsJson?: string;
    flowJson?: string;
  };

  let widgets: unknown[] | undefined;
  if (parsed.widgetsJson) {
    try {
      const w = JSON.parse(parsed.widgetsJson);
      if (Array.isArray(w)) widgets = w;
    } catch {
      // ignore malformed optional JSON
    }
  }

  let flowNodes: unknown[] | undefined;
  let flowEdges: unknown[] | undefined;
  if (parsed.flowJson) {
    try {
      const f = JSON.parse(parsed.flowJson) as { nodes?: unknown[]; edges?: unknown[] };
      if (Array.isArray(f.nodes)) flowNodes = f.nodes;
      if (Array.isArray(f.edges)) flowEdges = f.edges;
    } catch {
      // ignore malformed optional JSON
    }
  }

  const actionType = parsed.actionType || 'none';
  const hasAction =
    actionType !== 'none' &&
    (Boolean(parsed.parserScript) || Boolean(widgets?.length) || Boolean(flowNodes?.length));

  return {
    reply: parsed.reply || 'Done.',
    action: hasAction
      ? {
          type: actionType as 'parser' | 'dashboard' | 'flow' | 'all',
          ...(parsed.parserScript ? { parserScript: parsed.parserScript } : {}),
          ...(widgets ? { widgets } : {}),
          ...(flowNodes ? { flowNodes, flowEdges: flowEdges || [] } : {}),
        }
      : undefined,
  };
}
