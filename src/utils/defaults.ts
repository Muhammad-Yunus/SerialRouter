import { DashboardWidget, FlowEdge, FlowNode } from '../types/serial';

export const DEFAULT_WIDGETS: DashboardWidget[] = [
  {
    id: 'w-plotter-1',
    type: 'plotter',
    title: 'Real-Time Channel Plotter',
    colSpan: 3,
    config: {
      channels: ['temp', 'humidity', 'voltage', 'ch1', 'ch2'],
      maxPoints: 120,
      unit: '',
    },
  },
  {
    id: 'w-status-1',
    type: 'status',
    title: 'System & Alarm Indicators',
    colSpan: 1,
    config: {
      statusFields: ['fanOn', 'overTemp', 'overload', 'trigger'],
    },
  },
  {
    id: 'w-gauge-1',
    type: 'gauge',
    title: 'Primary Temperature',
    colSpan: 1,
    config: {
      field: 'temp',
      unit: '°C',
      min: 0,
      max: 60,
      warnThreshold: 34,
      critThreshold: 45,
    },
  },
  {
    id: 'w-gauge-2',
    type: 'gauge',
    title: 'Relative Humidity / Load',
    colSpan: 1,
    config: {
      field: 'humidity',
      unit: '%',
      min: 0,
      max: 100,
      warnThreshold: 75,
      critThreshold: 90,
    },
  },
  {
    id: 'w-kpi-1',
    type: 'kpi',
    title: 'Motor / Rotor Speed',
    colSpan: 1,
    config: {
      field: 'rpm',
      unit: 'RPM',
    },
  },
  {
    id: 'w-kpi-2',
    type: 'kpi',
    title: 'Barometric / Line Pressure',
    colSpan: 1,
    config: {
      field: 'pressure',
      unit: 'hPa',
    },
  },
  {
    id: 'w-table-1',
    type: 'table',
    title: 'Parsed Tabular Stream',
    colSpan: 4,
    config: {
      columns: [],
    },
  },
];

export const DEFAULT_FLOW_NODES: FlowNode[] = [
  {
    id: 'node-source',
    type: 'serial_source',
    label: 'USB Serial / RS485 In',
    x: 48,
    y: 170,
    enabled: true,
    config: {},
  },
  {
    id: 'node-split',
    type: 'split_fanout',
    label: 'Split / Fan-Out Router',
    x: 290,
    y: 170,
    enabled: true,
    config: {
      splitMode: 'clone_all',
    },
  },
  {
    id: 'node-batch',
    type: 'batch_hold',
    label: 'Hold & Batch (10 msgs / 3s)',
    x: 545,
    y: 72,
    enabled: true,
    config: {
      batchMode: 'count_or_time',
      batchSize: 10,
      holdMs: 3000,
      aggregateMode: 'array',
    },
  },
  {
    id: 'node-db',
    type: 'ingest_db',
    label: 'Direct DB Ingest',
    x: 815,
    y: 52,
    enabled: true,
    config: {
      dbTable: 'serial_telemetry',
    },
  },
  {
    id: 'node-http',
    type: 'ingest_http',
    label: 'HTTP Webhook Sink',
    x: 815,
    y: 178,
    enabled: true,
    config: {
      httpUrl: '',
      httpMethod: 'POST',
      httpUseEcho: true,
    },
  },
  {
    id: 'node-mqtt',
    type: 'ingest_mqtt',
    label: 'MQTT Stream Publish',
    x: 545,
    y: 280,
    enabled: false,
    config: {
      mqttBroker: 'wss://broker.emqx.io:8084/mqtt',
      mqttTopic: 'serialrouter/telemetry/{{target}}',
      mqttQos: 0,
      mqttRetain: false,
    },
  },
];

export const DEFAULT_FLOW_EDGES: FlowEdge[] = [
  { id: 'e-src-split', source: 'node-source', target: 'node-split' },
  { id: 'e-split-batch', source: 'node-split', target: 'node-batch' },
  { id: 'e-batch-db', source: 'node-batch', target: 'node-db' },
  { id: 'e-batch-http', source: 'node-batch', target: 'node-http' },
  { id: 'e-split-mqtt', source: 'node-split', target: 'node-mqtt' },
];
