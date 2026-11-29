export type ProtocolMode = 'raw' | 'hex' | 'modbus' | 'json';

export type ParityMode = 'none' | 'even' | 'odd';

export interface SerialConfig {
  baudRate: number;
  dataBits: 7 | 8;
  stopBits: 1 | 2;
  parity: ParityMode;
  delimiter: string; // e.g. '\n', '\r\n', ';', '' (timeout-based)
  protocolMode: ProtocolMode;
}

export interface ModbusDecoded {
  validCrc: boolean;
  slaveId: number;
  functionCode: number;
  functionName: string;
  byteCount?: number;
  registers?: number[];
  signedRegisters?: number[];
  float32Values?: number[];
  coils?: boolean[];
  crcReceived: number;
  crcComputed: number;
  isException?: boolean;
  exceptionCode?: number;
}

export interface SerialFrame {
  id: number;
  timestamp: number;
  direction: 'RX' | 'TX';
  rawBytes: Uint8Array;
  hex: string;
  text: string;
  modbus?: ModbusDecoded;
}

export interface ParsedRecord {
  id: string;
  frameId: number;
  timestamp: number;
  target?: string;
  fields: Record<string, string | number | boolean | null>;
}

export type BlockType =
  | 'split_delimiter'
  | 'regex_extract'
  | 'json_parse'
  | 'kv_parse'
  | 'modbus_map'
  | 'scale_math'
  | 'multi_target_split'
  | 'threshold_flag';

export interface BlockRule {
  id: string;
  type: BlockType;
  enabled: boolean;
  label: string;
  config: Record<string, string>;
}

export type WidgetType = 'plotter' | 'gauge' | 'status' | 'table' | 'kpi';

export interface DashboardWidget {
  id: string;
  type: WidgetType;
  title: string;
  colSpan: 1 | 2 | 3 | 4;
  height?: number;
  config: {
    channels?: string[]; // for plotter
    field?: string; // for gauge, kpi, status
    unit?: string;
    min?: number;
    max?: number;
    warnThreshold?: number;
    critThreshold?: number;
    statusFields?: string[]; // for multi-status widget
    columns?: string[]; // for table widget
    maxPoints?: number;
  };
}

export type FlowNodeType =
  | 'serial_source'
  | 'split_fanout'
  | 'batch_hold'
  | 'filter_transform'
  | 'ingest_db'
  | 'ingest_http'
  | 'ingest_mqtt';

export interface FlowNode {
  id: string;
  type: FlowNodeType;
  label: string;
  x: number;
  y: number;
  enabled: boolean;
  config: {
    // split_fanout
    splitMode?: 'clone_all' | 'split_field' | 'route_by_target';
    splitField?: string;
    // batch_hold
    batchMode?: 'count' | 'time' | 'count_or_time';
    batchSize?: number;
    holdMs?: number;
    aggregateMode?: 'array' | 'latest' | 'mean';
    // filter_transform
    filterExpr?: string;
    selectFields?: string;
    // ingest_db
    dbTable?: string;
    // ingest_http
    httpUrl?: string;
    httpMethod?: 'POST' | 'PUT' | 'PATCH';
    httpUseEcho?: boolean;
    httpHeadersJson?: string;
    // ingest_mqtt
    mqttBroker?: string;
    mqttTopic?: string;
    mqttQos?: 0 | 1 | 2;
    mqttRetain?: boolean;
  };
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  lastPulseAt?: number;
}

export interface NodeRuntimeStats {
  rxCount: number;
  txCount: number;
  heldCount: number;
  errorCount: number;
  lastStatus?: string;
  lastUpdated?: number;
}

export interface IngestDeliveryLog {
  id: string;
  timestamp: number;
  nodeId: string;
  nodeLabel: string;
  targetType: 'db' | 'http' | 'mqtt' | 'batch';
  summary: string;
  status: 'ok' | 'error' | 'held';
  latencyMs?: number;
  detail?: string;
}

export interface AiAgentAction {
  type: 'parser' | 'dashboard' | 'flow' | 'all';
  parserScript?: string;
  parserBlocks?: BlockRule[];
  widgets?: DashboardWidget[];
  flowNodes?: FlowNode[];
  flowEdges?: FlowEdge[];
}

export interface AiProviderStatus {
  primaryProvider: 'openai-compatible' | 'gemini' | 'none';
  openAiConfigured: boolean;
  openAiModel?: string;
  geminiConfigured: boolean;
  geminiModel: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imageDataUrl?: string;
  action?: AiAgentAction;
  applied?: boolean;
  timestamp: number;
  error?: boolean;
  provider?: 'gemini' | 'openai-compatible';
  model?: string;
  fallbackFrom?: 'gemini' | 'openai-compatible';
}
