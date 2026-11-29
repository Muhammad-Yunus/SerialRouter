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

  const nodeIds = new Set(safeNodes.map((n) => n.id));
  const seenEdgePairs = new Set<string>();
  const safeEdges: FlowEdge[] = [];

  rawEdges.forEach((e, idx) => {
    if (!e || typeof e !== 'object') return;
    if (!nodeIds.has(e.source) || !nodeIds.has(e.target) || e.source === e.target) return;
    const pairKey = `${e.source}->${e.target}`;
    if (seenEdgePairs.has(pairKey)) return;
    seenEdgePairs.add(pairKey);
    safeEdges.push({
      id: typeof e.id === 'string' && e.id.trim() ? e.id.trim() : `ai-edge-${idx + 1}`,
      source: e.source,
      target: e.target,
    });
  });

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
        // Guard against cycles exceeding node count
        if (candidateLayer < nodes.length) {
          layer.set(nextId, candidateLayer);
          queue.push(nextId);
        }
      }
    }
  }

  // Assign any disconnected components cleanly
  nodes.forEach((n) => {
    if (!layer.has(n.id)) {
      layer.set(n.id, 0);
    }
  });

  // Group nodes by column layer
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

    // Sort nodes within column by average parent Y to minimize wire crossings, then existing Y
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
