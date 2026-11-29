import { useRef, useState } from 'react';
import {
  Bot,
  Database,
  Filter,
  GitBranch,
  Globe,
  Layers,
  LayoutGrid,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Square,
  Trash2,
  Usb,
} from 'lucide-react';
import {
  FlowEdge,
  FlowNode,
  FlowNodeType,
  IngestDeliveryLog,
  NodeRuntimeStats,
} from '../types/serial';
import { FLOW_NODE_HEIGHT, FLOW_NODE_WIDTH, layoutFlowNodes } from '../utils/flowLayout';

interface FlowPipelineViewProps {
  nodes: FlowNode[];
  edges: FlowEdge[];
  onChangeFlow: (nodes: FlowNode[], edges: FlowEdge[]) => void;
  pipelineActive: boolean;
  onTogglePipeline: () => void;
  nodeStats: Record<string, NodeRuntimeStats>;
  edgePulses: Record<string, number>;
  logs: IngestDeliveryLog[];
  onFlushBatches: () => void;
  onResetStats: () => void;
  onOpenAiFlow: () => void;
}

const NODE_WIDTH = FLOW_NODE_WIDTH;
const NODE_HEIGHT = FLOW_NODE_HEIGHT;

const NODE_META: Record<
  FlowNodeType,
  { title: string; accent: string; icon: typeof Usb; hasInput: boolean; hasOutput: boolean }
> = {
  serial_source: {
    title: 'Serial Source',
    accent: 'border-sky-300 dark:border-sky-700 bg-sky-50/70 dark:bg-sky-950/30',
    icon: Usb,
    hasInput: false,
    hasOutput: true,
  },
  split_fanout: {
    title: 'Split / Fan-Out',
    accent: 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/30',
    icon: GitBranch,
    hasInput: true,
    hasOutput: true,
  },
  batch_hold: {
    title: 'Batch / Hold',
    accent: 'border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30',
    icon: Layers,
    hasInput: true,
    hasOutput: true,
  },
  filter_transform: {
    title: 'Filter / Rule',
    accent: 'border-violet-300 dark:border-violet-700 bg-violet-50/70 dark:bg-violet-950/30',
    icon: Filter,
    hasInput: true,
    hasOutput: true,
  },
  ingest_db: {
    title: 'Direct DB',
    accent: 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/30',
    icon: Database,
    hasInput: true,
    hasOutput: false,
  },
  ingest_http: {
    title: 'HTTP Webhook',
    accent: 'border-cyan-300 dark:border-cyan-700 bg-cyan-50/70 dark:bg-cyan-950/30',
    icon: Globe,
    hasInput: true,
    hasOutput: false,
  },
  ingest_mqtt: {
    title: 'MQTT Publish',
    accent: 'border-teal-300 dark:border-teal-700 bg-teal-50/70 dark:bg-teal-950/30',
    icon: Radio,
    hasInput: true,
    hasOutput: false,
  },
};

export function FlowPipelineView({
  nodes,
  edges,
  onChangeFlow,
  pipelineActive,
  onTogglePipeline,
  nodeStats,
  edgePulses,
  logs,
  onFlushBatches,
  onResetStats,
  onOpenAiFlow,
}: FlowPipelineViewProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(nodes[0]?.id ?? null);
  const [wiringFromId, setWiringFromId] = useState<string | null>(null);
  const dragStateRef = useRef<{
    nodeId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;

  const handleAddNode = (type: FlowNodeType) => {
    const meta = NODE_META[type];
    let candidateX = 80;
    let candidateY = 64;
    for (let attempt = 0; attempt < 24; attempt++) {
      const collides = nodes.some(
        (n) =>
          Math.abs(n.x - candidateX) < NODE_WIDTH + 32 &&
          Math.abs(n.y - candidateY) < NODE_HEIGHT + 24
      );
      if (!collides) break;
      candidateX += 70;
      if (candidateX > 760) {
        candidateX = 80;
        candidateY += NODE_HEIGHT + 36;
      }
    }

    const next: FlowNode = {
      id: `node-${Date.now()}`,
      type,
      label: meta.title,
      x: candidateX,
      y: candidateY,
      enabled: true,
      config:
        type === 'batch_hold'
          ? { batchMode: 'count_or_time', batchSize: 10, holdMs: 3000, aggregateMode: 'array' }
          : type === 'split_fanout'
            ? { splitMode: 'clone_all' }
            : type === 'ingest_db'
              ? { dbTable: 'serial_telemetry' }
              : type === 'ingest_http'
                ? { httpMethod: 'POST', httpUseEcho: true, httpUrl: '' }
                : type === 'ingest_mqtt'
                  ? { mqttBroker: 'wss://broker.emqx.io:8084/mqtt', mqttTopic: 'serialrouter/telemetry', mqttQos: 0 }
                  : {},
    };
    onChangeFlow([...nodes, next], edges);
    setSelectedNodeId(next.id);
  };

  const handleTidyLayout = () => {
    onChangeFlow(layoutFlowNodes(nodes, edges), edges);
  };

  const updateSelectedNode = (patch: Partial<FlowNode> | { configPatch: Partial<FlowNode['config']> }) => {
    if (!selectedNode) return;
    const updated = nodes.map((n) => {
      if (n.id !== selectedNode.id) return n;
      if ('configPatch' in patch) {
        return { ...n, config: { ...n.config, ...patch.configPatch } };
      }
      return { ...n, ...patch };
    });
    onChangeFlow(updated, edges);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    onChangeFlow(
      nodes.map((n) =>
        n.id === drag.nodeId
          ? { ...n, x: Math.max(12, Math.round(drag.origX + dx)), y: Math.max(12, Math.round(drag.origY + dy)) }
          : n
      ),
      edges
    );
  };

  const handlePointerUp = () => {
    dragStateRef.current = null;
  };

  const now = Date.now();

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Flow Control Header */}
      <div className="shrink-0 px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            Node Integration Pipeline
          </h1>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Fan-out 1 serial line to multiple targets · Batch/Hold · DB · HTTP · MQTT
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenAiFlow}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5" />
            <span>AI Build Flow</span>
          </button>

          <button
            type="button"
            onClick={handleTidyLayout}
            title="Auto-arrange nodes cleanly without overlaps"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-indigo-500" />
            <span>Tidy Layout</span>
          </button>

          <button
            type="button"
            onClick={onFlushBatches}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Flush Batches
          </button>

          <button
            type="button"
            onClick={onResetStats}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            title="Reset counters & logs"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onTogglePipeline}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer transition-colors ${
              pipelineActive ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {pipelineActive ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{pipelineActive ? 'Stop Pipeline' : 'Deploy & Run Flow'}</span>
          </button>
        </div>
      </div>

      {/* Main 3-Column Node-RED Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Node Palette */}
        <aside className="w-52 shrink-0 border-r border-slate-200/80 dark:border-slate-800 bg-[#F8FAFD] dark:bg-[#111827] p-3 overflow-y-auto space-y-2">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 pb-1">
            Node Palette
          </div>
          {(Object.keys(NODE_META) as FlowNodeType[]).map((type) => {
            const meta = NODE_META[type];
            const Icon = meta.icon;
            return (
              <button
                key={type}
                type="button"
                onClick={() => handleAddNode(type)}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400 dark:hover:border-indigo-600 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Icon className="w-3.5 h-3.5 text-indigo-500" />
                  <span>{meta.title}</span>
                </span>
                <Plus className="w-3 h-3 text-slate-400" />
              </button>
            );
          })}
          <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 leading-relaxed">
            Drag nodes to position. Click an output port dot, then click an input port dot to connect wires. Click any wire to delete it.
          </p>
        </aside>

        {/* Center Canvas + Bottom Logs */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <div
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onClick={() => setWiringFromId(null)}
            className="relative flex-1 min-h-0 overflow-auto bg-[#F4F7FB] dark:bg-[#0B1120]"
            style={{
              backgroundImage:
                'radial-gradient(circle, rgba(148,163,184,0.28) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            <div
              className="relative w-full h-full"
              style={{
                minWidth: Math.max(
                  1060,
                  nodes.reduce((max, n) => Math.max(max, n.x + NODE_WIDTH + 90), 1060)
                ),
                minHeight: Math.max(
                  440,
                  nodes.reduce((max, n) => Math.max(max, n.y + NODE_HEIGHT + 90), 440)
                ),
              }}
            >
              {/* SVG Edges */}
              <svg className="absolute inset-0 w-full h-full pointer-events-none">
                {edges.map((edge) => {
                  const src = nodes.find((n) => n.id === edge.source);
                  const dst = nodes.find((n) => n.id === edge.target);
                  if (!src || !dst) return null;

                  const x1 = src.x + NODE_WIDTH;
                  const y1 = src.y + NODE_HEIGHT / 2;
                  const x2 = dst.x;
                  const y2 = dst.y + NODE_HEIGHT / 2;
                  const dx = Math.max(48, Math.abs(x2 - x1) * 0.5);
                  const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                  const pulsedRecently = edgePulses[edge.id] && now - edgePulses[edge.id] < 900;

                  return (
                    <g key={edge.id} className="pointer-events-auto cursor-pointer">
                      <path
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={14}
                        onClick={(e) => {
                          e.stopPropagation();
                          onChangeFlow(
                            nodes,
                            edges.filter((ed) => ed.id !== edge.id)
                          );
                        }}
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke={pulsedRecently ? '#5B6EE1' : '#94A3B8'}
                        strokeWidth={pulsedRecently ? 2.5 : 1.75}
                        strokeOpacity={pulsedRecently ? 1 : 0.55}
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Draggable Nodes */}
              {nodes.map((node) => {
                const meta = NODE_META[node.type];
                const Icon = meta.icon;
                const isSelected = selectedNodeId === node.id;
                const st = nodeStats[node.id];

                return (
                  <div
                    key={node.id}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedNodeId(node.id);
                      dragStateRef.current = {
                        nodeId: node.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: node.x,
                        origY: node.y,
                      };
                    }}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      transform: `translate3d(${node.x}px, ${node.y}px, 0)`,
                      width: NODE_WIDTH,
                      height: NODE_HEIGHT,
                    }}
                    className={`absolute top-0 left-0 rounded-xl border p-2.5 select-none cursor-grab active:cursor-grabbing flex flex-col justify-between transition-shadow ${
                      meta.accent
                    } ${
                      isSelected
                        ? 'ring-2 ring-indigo-500 shadow-sm'
                        : 'hover:shadow-xs'
                    } ${!node.enabled ? 'opacity-50' : ''}`}
                  >
                    {/* Input Port */}
                    {meta.hasInput && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (wiringFromId && wiringFromId !== node.id) {
                            const exists = edges.some(
                              (ed) => ed.source === wiringFromId && ed.target === node.id
                            );
                            if (!exists) {
                              onChangeFlow(nodes, [
                                ...edges,
                                { id: `e-${Date.now()}`, source: wiringFromId, target: node.id },
                              ]);
                            }
                            setWiringFromId(null);
                          }
                        }}
                        title="Connect wire to this input"
                        className={`absolute -left-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-white dark:border-slate-900 cursor-pointer ${
                          wiringFromId ? 'bg-indigo-500 scale-110' : 'bg-slate-400 dark:bg-slate-500'
                        }`}
                      />
                    )}

                    {/* Output Port */}
                    {meta.hasOutput && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setWiringFromId((prev) => (prev === node.id ? null : node.id));
                        }}
                        title="Click to start wire connection"
                        className={`absolute -right-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-white dark:border-slate-900 cursor-pointer ${
                          wiringFromId === node.id
                            ? 'bg-indigo-600 ring-2 ring-indigo-300'
                            : 'bg-indigo-500 hover:bg-indigo-600'
                        }`}
                      />
                    )}

                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Icon className="w-3.5 h-3.5 text-slate-700 dark:text-slate-200 shrink-0" />
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {node.label}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                        {node.enabled ? 'ON' : 'OFF'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      <span>
                        rx {st?.rxCount ?? 0} · tx {st?.txCount ?? 0}
                      </span>
                      {node.type === 'batch_hold' && (
                        <span className="text-amber-700 dark:text-amber-400">
                          hold {st?.heldCount ?? 0}
                        </span>
                      )}
                      {node.type !== 'batch_hold' && st?.lastStatus && (
                        <span className="truncate max-w-[82px] text-slate-500 dark:text-slate-400">
                          {st.lastStatus}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom Delivery Logs */}
          <div className="h-44 shrink-0 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-col">
            <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                Pipeline Delivery & Batch Execution Log
              </span>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {logs.length} events
              </span>
            </div>
            <div className="flex-1 overflow-y-auto font-mono text-xs divide-y divide-slate-100 dark:divide-slate-800/70">
              {logs.length === 0 ? (
                <div className="p-4 text-center text-slate-400">
                  Enable &ldquo;Deploy & Run Flow&rdquo; and stream serial frames to see DB, HTTP, MQTT, and Batch deliveries here.
                </div>
              ) : (
                logs.map((log) => (
                  <div key={log.id} className="px-3.5 py-1.5 flex items-center gap-3 tabular-nums">
                    <span className="text-slate-400 text-[11px] shrink-0">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                    <span
                      className={`text-[11px] font-semibold uppercase shrink-0 w-12 ${
                        log.status === 'error'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {log.targetType}
                    </span>
                    <span className="text-slate-700 dark:text-slate-300 font-medium shrink-0">
                      {log.nodeLabel}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 truncate flex-1">
                      {log.summary}
                    </span>
                    {log.latencyMs !== undefined && (
                      <span className="text-slate-400 text-[11px] shrink-0">{log.latencyMs}ms</span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right Node Inspector */}
        <aside className="w-72 shrink-0 border-l border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 overflow-y-auto">
          {!selectedNode ? (
            <div className="text-xs text-slate-400 py-8 text-center">
              Select a node on the canvas to configure its parameters.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Node Inspector
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onChangeFlow(
                      nodes.filter((n) => n.id !== selectedNode.id),
                      edges.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id)
                    );
                    setSelectedNodeId(null);
                  }}
                  className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                  title="Delete node"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <label className="flex flex-col gap-1 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Label</span>
                <input
                  type="text"
                  value={selectedNode.label}
                  onChange={(e) => updateSelectedNode({ label: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedNode.enabled}
                  onChange={(e) => updateSelectedNode({ enabled: e.target.checked })}
                  className="rounded border-slate-300 text-indigo-600"
                />
                <span>Node Enabled</span>
              </label>

              {selectedNode.type === 'split_fanout' && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Split Strategy</span>
                    <select
                      value={selectedNode.config.splitMode || 'clone_all'}
                      onChange={(e) =>
                        updateSelectedNode({
                          configPatch: { splitMode: e.target.value as FlowNode['config']['splitMode'] },
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    >
                      <option value="clone_all">Fan-out Clone to All Wires</option>
                      <option value="split_field">Split Delimited Field (;)</option>
                      <option value="route_by_target">Preserve Target Metadata</option>
                    </select>
                  </label>
                  {selectedNode.config.splitMode === 'split_field' && (
                    <label className="flex flex-col gap-1 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Field Name</span>
                      <input
                        type="text"
                        value={selectedNode.config.splitField || ''}
                        onChange={(e) =>
                          updateSelectedNode({ configPatch: { splitField: e.target.value } })
                        }
                        placeholder="e.g. payload"
                        className="px-2.5 py-1.5 rounded-lg font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                      />
                    </label>
                  )}
                </div>
              )}

              {selectedNode.type === 'batch_hold' && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Hold Trigger Mode</span>
                    <select
                      value={selectedNode.config.batchMode || 'count_or_time'}
                      onChange={(e) =>
                        updateSelectedNode({
                          configPatch: { batchMode: e.target.value as FlowNode['config']['batchMode'] },
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    >
                      <option value="count_or_time">Count N or Timeout T</option>
                      <option value="count">Count N Messages</option>
                      <option value="time">Time Window Only</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Batch Count (N)</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={selectedNode.config.batchSize ?? 10}
                      onChange={(e) =>
                        updateSelectedNode({ configPatch: { batchSize: Number(e.target.value) } })
                      }
                      className="px-2.5 py-1.5 rounded-lg font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Hold Window (ms)</span>
                    <input
                      type="number"
                      min={200}
                      max={60000}
                      step={250}
                      value={selectedNode.config.holdMs ?? 3000}
                      onChange={(e) =>
                        updateSelectedNode({ configPatch: { holdMs: Number(e.target.value) } })
                      }
                      className="px-2.5 py-1.5 rounded-lg font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Flush Output</span>
                    <select
                      value={selectedNode.config.aggregateMode || 'array'}
                      onChange={(e) =>
                        updateSelectedNode({
                          configPatch: { aggregateMode: e.target.value as FlowNode['config']['aggregateMode'] },
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    >
                      <option value="array">All Held Records (Array)</option>
                      <option value="mean">Mean / Downsample Summary</option>
                      <option value="latest">Latest Record Only</option>
                    </select>
                  </label>
                </div>
              )}

              {selectedNode.type === 'filter_transform' && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">JS Filter / Transform Expr</span>
                    <input
                      type="text"
                      value={selectedNode.config.filterExpr || ''}
                      onChange={(e) =>
                        updateSelectedNode({ configPatch: { filterExpr: e.target.value } })
                      }
                      placeholder="record.temp > 30  or  { temp: record.temp }"
                      className="px-2.5 py-1.5 rounded-lg font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Keep Only Fields (optional)</span>
                    <input
                      type="text"
                      value={selectedNode.config.selectFields || ''}
                      onChange={(e) =>
                        updateSelectedNode({ configPatch: { selectFields: e.target.value } })
                      }
                      placeholder="e.g. temp, humidity"
                      className="px-2.5 py-1.5 rounded-lg font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                  </label>
                </div>
              )}

              {selectedNode.type === 'ingest_db' && (
                <label className="flex flex-col gap-1 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Database Table Name</span>
                  <input
                    type="text"
                    value={selectedNode.config.dbTable || 'serial_telemetry'}
                    onChange={(e) =>
                      updateSelectedNode({ configPatch: { dbTable: e.target.value } })
                    }
                    className="px-2.5 py-1.5 rounded-lg font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </label>
              )}

              {selectedNode.type === 'ingest_http' && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedNode.config.httpUseEcho)}
                      onChange={(e) =>
                        updateSelectedNode({ configPatch: { httpUseEcho: e.target.checked } })
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    <span>Use Built-in Echo Webhook Sink</span>
                  </label>

                  {!selectedNode.config.httpUseEcho && (
                    <label className="flex flex-col gap-1 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">External HTTPS Endpoint</span>
                      <input
                        type="url"
                        value={selectedNode.config.httpUrl || ''}
                        onChange={(e) =>
                          updateSelectedNode({ configPatch: { httpUrl: e.target.value } })
                        }
                        placeholder="https://api.example.com/ingest"
                        className="px-2.5 py-1.5 rounded-lg font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                      />
                    </label>
                  )}

                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">HTTP Method</span>
                    <select
                      value={selectedNode.config.httpMethod || 'POST'}
                      onChange={(e) =>
                        updateSelectedNode({
                          configPatch: { httpMethod: e.target.value as 'POST' | 'PUT' | 'PATCH' },
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    >
                      <option value="POST">POST</option>
                      <option value="PUT">PUT</option>
                      <option value="PATCH">PATCH</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Custom Headers (JSON)</span>
                    <textarea
                      rows={2}
                      value={selectedNode.config.httpHeadersJson || ''}
                      onChange={(e) =>
                        updateSelectedNode({ configPatch: { httpHeadersJson: e.target.value } })
                      }
                      placeholder='{"Authorization": "Bearer ..."}'
                      className="px-2.5 py-1.5 rounded-lg font-mono text-[11px] bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                  </label>
                </div>
              )}

              {selectedNode.type === 'ingest_mqtt' && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Broker URL</span>
                    <input
                      type="text"
                      value={selectedNode.config.mqttBroker || ''}
                      onChange={(e) =>
                        updateSelectedNode({ configPatch: { mqttBroker: e.target.value } })
                      }
                      placeholder="wss://broker.emqx.io:8084/mqtt"
                      className="px-2.5 py-1.5 rounded-lg font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Topic Template</span>
                    <input
                      type="text"
                      value={selectedNode.config.mqttTopic || ''}
                      onChange={(e) =>
                        updateSelectedNode({ configPatch: { mqttTopic: e.target.value } })
                      }
                      placeholder="serialrouter/telemetry/{{target}}"
                      className="px-2.5 py-1.5 rounded-lg font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                  </label>
                  <div className="flex items-center gap-3">
                    <label className="flex flex-col gap-1 text-xs flex-1">
                      <span className="text-slate-500 dark:text-slate-400">QoS</span>
                      <select
                        value={selectedNode.config.mqttQos ?? 0}
                        onChange={(e) =>
                          updateSelectedNode({
                            configPatch: { mqttQos: Number(e.target.value) as 0 | 1 | 2 },
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                      >
                        <option value={0}>0 (At most once)</option>
                        <option value={1}>1 (At least once)</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-1.5 text-xs pt-4 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedNode.config.mqttRetain)}
                        onChange={(e) =>
                          updateSelectedNode({ configPatch: { mqttRetain: e.target.checked } })
                        }
                      />
                      <span>Retain</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
