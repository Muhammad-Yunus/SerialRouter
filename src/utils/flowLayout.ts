import { FlowEdge, FlowNode, FlowNodeType } from '../types/serial';

export const FLOW_NODE_WIDTH = 204;
export const FLOW_NODE_HEIGHT = 76;

const COL_GAP = 272;
const ROW_GAP = 114;
const START_X = 48;
const START_Y = 56;

const VALID_NODE_TYPES = new Set<FlowNodeType>([
  'serial_source',
  'split_fanout',
  'batch_hold',
  'filter_transform',
  'ingest_db',
  'ingest_http',
  'ingest_mqtt',
]);

function readEndpointRef(raw: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const val = raw[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
    if (val && typeof val === 'object') {
      const nested = val as Record<string, unknown>;
      if (typeof nested.id === 'string' && nested.id.trim()) return nested.id.trim();
      if (typeof nested.nodeId === 'string' && nested.nodeId.trim()) return nested.nodeId.trim();
    }
  }
  return null;
}

function resolveNodeId(ref: string | null, nodes: FlowNode[]): string | null {
  if (!ref) return null;
  if (nodes.some((n) => n.id === ref)) return ref;

  const lower = ref.toLowerCase();
  const ciMatch = nodes.find((n) => n.id.toLowerCase() === lower);
  if (ciMatch) return ciMatch.id;

  const labelMatches = nodes.filter((n) => n.label.trim().toLowerCase() === lower);
  if (labelMatches.length === 1) return labelMatches[0].id;

  const typeMatches = nodes.filter((n) => n.type.toLowerCase() === lower);
  if (typeMatches.length === 1) return typeMatches[0].id;

  return null;
}

export function normalizeAiFlowGraph(
  rawNodes: FlowNode[],
  rawEdges: FlowEdge[]
): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const safeNodes: FlowNode[] = rawNodes
    .filter((n) => n && typeof n === 'object' && VALID_NODE_TYPES.has(n.type))
    .map((n, idx) => ({
      id: typeof n.id === 'string' && n.id.trim() ? n.id.trim() : `ai-node-${idx + 1}`,
      type: n.type,
      label: typeof n.label === 'string' && n.label.trim() ? n.label.trim() : n.type,
      x: typeof n.x === 'number' && Number.isFinite(n.x) ? n.x : START_X,
      y: typeof n.y === 'number' && Number.isFinite(n.y) ? n.y : START_Y,
      enabled: n.enabled !== false,
      config: n.config && typeof n.config === 'object' ? { ...n.config } : {},
    }));

  const seenEdgePairs = new Set<string>();
  const safeEdges: FlowEdge[] = [];

  rawEdges.forEach((rawEdge, idx) => {
    if (!rawEdge || typeof rawEdge !== 'object') return;
    const obj = rawEdge as unknown as Record<string, unknown>;
    const rawSrc = readEndpointRef(obj, [
      'source',
      'from',
      'sourceId',
      'sourceNodeId',
      'fromNode',
      'from_node',
      'source_id',
      'src',
    ]);
    const rawDst = readEndpointRef(obj, [
      'target',
      'to',
      'targetId',
      'targetNodeId',
      'toNode',
      'to_node',
      'target_id',
      'dst',
    ]);

    const source = resolveNodeId(rawSrc, safeNodes);
    const target = resolveNodeId(rawDst, safeNodes);

    if (!source || !target || source === target) return;
    const pairKey = `${source}->${target}`;
    if (seenEdgePairs.has(pairKey)) return;
    seenEdgePairs.add(pairKey);
    safeEdges.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `ai-edge-${idx + 1}`,
      source,
      target,
    });
  });

  // Safety net: if AI intended edges (rawEdges non-empty) or produced a linear multi-node pipeline
  // whose edge keys could not be resolved, wire non-sink nodes sequentially so no pipeline is stranded.
  if (safeEdges.length === 0 && safeNodes.length >= 2) {
    const isSink = (t: FlowNodeType) =>
      t === 'ingest_db' || t === 'ingest_http' || t === 'ingest_mqtt';
    let lastNonSinkId = safeNodes[0].id;

    for (let i = 1; i < safeNodes.length; i++) {
      const curr = safeNodes[i];
      safeEdges.push({
        id: `ai-edge-auto-${i}`,
        source: lastNonSinkId,
        target: curr.id,
      });
      if (!isSink(curr.type)) {
        lastNonSinkId = curr.id;
      }
    }
  }

  return {
    nodes: layoutFlowNodes(safeNodes, safeEdges),
    edges: safeEdges,
  };
}

/**
 * Deterministic layered DAG auto-layout that eliminates overlapping nodes
 * and orders branches cleanly from left to right.
 */
export function layoutFlowNodes(nodes: FlowNode[], edges: FlowEdge[]): FlowNode[] {
  if (nodes.length === 0) return nodes;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();

  nodes.forEach((n) => {
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
  });

  edges.forEach((e) => {
    if (nodeMap.has(e.source) && nodeMap.has(e.target) && e.source !== e.target) {
      outgoing.get(e.source)!.push(e.target);
      incoming.get(e.target)!.push(e.source);
    }
  });

  // Compute topological longest-path layer for each node (cycle-safe)
  const layer = new Map<string, number>();
  const roots = nodes.filter(
    (n) => (incoming.get(n.id)?.length ?? 0) === 0 || n.type === 'serial_source'
  );
  const seedQueue = roots.length > 0 ? roots.map((r) => r.id) : [nodes[0].id];

  seedQueue.forEach((id) => layer.set(id, 0));

  const maxIterations = nodes.length * Math.max(1, edges.length + 1);
  const queue = [...seedQueue];
  let steps = 0;

  while (queue.length > 0 && steps < maxIterations) {
    steps += 1;
    const curr = queue.shift()!;
    const currLayer = layer.get(curr) ?? 0;
    for (const nextId of outgoing.get(curr) ?? []) {
      const candidateLayer = currLayer + 1;
      const existing = layer.get(nextId);
      if (existing === undefined || candidateLayer > existing) {
        if (candidateLayer < nodes.length) {
          layer.set(nextId, candidateLayer);
          queue.push(nextId);
        }
      }
    }
  }

  nodes.forEach((n) => {
    if (!layer.has(n.id)) {
      layer.set(n.id, 0);
    }
  });

  const columns = new Map<number, FlowNode[]>();
  nodes.forEach((n) => {
    const col = layer.get(n.id) ?? 0;
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col)!.push(n);
  });

  const sortedColKeys = Array.from(columns.keys()).sort((a, b) => a - b);
  let maxRows = 1;
  sortedColKeys.forEach((col) => {
    const list = columns.get(col)!;
    if (list.length > maxRows) maxRows = list.length;
  });

  const totalCanvasHeight = (maxRows - 1) * ROW_GAP;
  const assignedY = new Map<string, number>();
  const positioned = new Map<string, FlowNode>();

  sortedColKeys.forEach((col, colIdx) => {
    const colNodes = columns.get(col)!;

    colNodes.sort((a, b) => {
      const parentsA = incoming.get(a.id) ?? [];
      const parentsB = incoming.get(b.id) ?? [];
      const avgParentA =
        parentsA.length > 0
          ? parentsA.reduce((acc, pid) => acc + (assignedY.get(pid) ?? nodeMap.get(pid)?.y ?? 0), 0) /
            parentsA.length
          : a.y;
      const avgParentB =
        parentsB.length > 0
          ? parentsB.reduce((acc, pid) => acc + (assignedY.get(pid) ?? nodeMap.get(pid)?.y ?? 0), 0) /
            parentsB.length
          : b.y;
      if (Math.abs(avgParentA - avgParentB) > 1) return avgParentA - avgParentB;
      return a.y - b.y;
    });

    const colSpanHeight = (colNodes.length - 1) * ROW_GAP;
    const verticalOffset = Math.max(0, Math.round((totalCanvasHeight - colSpanHeight) / 2));

    colNodes.forEach((node, rowIdx) => {
      const x = START_X + colIdx * COL_GAP;
      const y = START_Y + verticalOffset + rowIdx * ROW_GAP;
      assignedY.set(node.id, y);
      positioned.set(node.id, { ...node, x, y });
    });
  });

  return nodes.map((n) => positioned.get(n.id) ?? n);
}
