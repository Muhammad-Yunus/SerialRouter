import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlowEdge,
  FlowNode,
  IngestDeliveryLog,
  NodeRuntimeStats,
  ParsedRecord,
} from '../types/serial';

function interpolateTopic(template: string, record: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    const val = record[key];
    return val !== undefined && val !== null ? String(val) : 'default';
  });
}

function summarizeBatchMean(records: ParsedRecord[]): Record<string, unknown> {
  const sums: Record<string, number> = {};
  const counts: Record<string, number> = {};
  const latest: Record<string, unknown> = {};

  for (const r of records) {
    for (const [k, v] of Object.entries(r.fields)) {
      latest[k] = v;
      if (typeof v === 'number' && Number.isFinite(v)) {
        sums[k] = (sums[k] ?? 0) + v;
        counts[k] = (counts[k] ?? 0) + 1;
      }
    }
  }

  const out: Record<string, unknown> = { ...latest, _batchCount: records.length };
  for (const [k, sum] of Object.entries(sums)) {
    out[k] = Number((sum / counts[k]).toFixed(4));
  }
  return out;
}

export function usePipelineRunner(
  nodes: FlowNode[],
  edges: FlowEdge[],
  pipelineActive: boolean
) {
  const [nodeStats, setNodeStats] = useState<Record<string, NodeRuntimeStats>>({});
  const [edgePulses, setEdgePulses] = useState<Record<string, number>>({});
  const [logs, setLogs] = useState<IngestDeliveryLog[]>([]);

  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const edgesRef = useRef(edges);
  edgesRef.current = edges;
  const activeRef = useRef(pipelineActive);
  activeRef.current = pipelineActive;

  const statsRef = useRef<Record<string, NodeRuntimeStats>>({});
  const pulsesRef = useRef<Record<string, number>>({});
  const logsBufRef = useRef<IngestDeliveryLog[]>([]);
  const batchBuffersRef = useRef<Record<string, ParsedRecord[]>>({});
  const batchTimersRef = useRef<Record<string, number>>({});

  const bumpStat = useCallback(
    (nodeId: string, patch: Partial<NodeRuntimeStats>, addRx = 0, addTx = 0, addErr = 0) => {
      const prev = statsRef.current[nodeId] || {
        rxCount: 0,
        txCount: 0,
        heldCount: 0,
        errorCount: 0,
      };
      statsRef.current[nodeId] = {
        ...prev,
        ...patch,
        rxCount: prev.rxCount + addRx,
        txCount: prev.txCount + addTx,
        errorCount: prev.errorCount + addErr,
        lastUpdated: Date.now(),
      };
    },
    []
  );

  const pushLog = useCallback((entry: Omit<IngestDeliveryLog, 'id' | 'timestamp'>) => {
    logsBufRef.current.unshift({
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
    });
    if (logsBufRef.current.length > 150) {
      logsBufRef.current.length = 150;
    }
  }, []);

  // Periodic UI state flush for pipeline stats and logs
  useEffect(() => {
    const t = window.setInterval(() => {
      setNodeStats({ ...statsRef.current });
      setEdgePulses({ ...pulsesRef.current });
      setLogs([...logsBufRef.current]);
    }, 250);
    return () => window.clearInterval(t);
  }, []);

  const dispatchToNodeRef = useRef<(nodeId: string, records: ParsedRecord[]) => void>(() => {});

  const forwardDownstream = useCallback((sourceNodeId: string, records: ParsedRecord[]) => {
    if (records.length === 0) return;
    const outgoing = edgesRef.current.filter((e) => e.source === sourceNodeId);
    const now = Date.now();
    for (const edge of outgoing) {
      pulsesRef.current[edge.id] = now;
      dispatchToNodeRef.current(edge.target, records);
    }
  }, []);

  const flushBatchNode = useCallback(
    (node: FlowNode) => {
      const buf = batchBuffersRef.current[node.id];
      if (!buf || buf.length === 0) return;
      const batch = buf.splice(0, buf.length);
      if (batchTimersRef.current[node.id]) {
        window.clearTimeout(batchTimersRef.current[node.id]);
        delete batchTimersRef.current[node.id];
      }

      let outRecords = batch;
      if (node.config.aggregateMode === 'latest') {
        outRecords = [batch[batch.length - 1]];
      } else if (node.config.aggregateMode === 'mean') {
        const meanFields = summarizeBatchMean(batch);
        outRecords = [
          {
            id: `batch-mean-${Date.now()}`,
            frameId: batch[batch.length - 1].frameId,
            timestamp: Date.now(),
            target: batch[batch.length - 1].target,
            fields: meanFields as ParsedRecord['fields'],
          },
        ];
      }

      bumpStat(node.id, { heldCount: 0, lastStatus: `Flushed ${batch.length}` }, 0, outRecords.length);
      pushLog({
        nodeId: node.id,
        nodeLabel: node.label,
        targetType: 'batch',
        status: 'ok',
        summary: `Released batch of ${batch.length} record(s) -> ${outRecords.length} msg`,
      });
      forwardDownstream(node.id, outRecords);
    },
    [bumpStat, forwardDownstream, pushLog]
  );

  const executeSink = useCallback(async (node: FlowNode, records: ParsedRecord[]) => {
    if (node.type === 'ingest_db') {
      const table = node.config.dbTable?.trim() || 'serial_telemetry';
      const t0 = Date.now();
      try {
        const res = await fetch('/api/ingest/db', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            table,
            batchId: `b-${t0}`,
            source: node.label,
            records: records.map((r) => ({
              _frameId: r.frameId,
              _ts: r.timestamp,
              ...(r.target ? { _target: r.target } : {}),
              ...r.fields,
            })),
          }),
        });
        const data = (await res.json()) as { ok?: boolean; inserted?: number; totalInTable?: number; error?: string };
        const latencyMs = Date.now() - t0;
        if (!res.ok) throw new Error(data.error || 'DB write failed');
        bumpStat(node.id, { lastStatus: `${data.totalInTable ?? ''} rows` }, 0, records.length);
        pushLog({
          nodeId: node.id,
          nodeLabel: node.label,
          targetType: 'db',
          status: 'ok',
          latencyMs,
          summary: `Inserted ${data.inserted} row(s) into "${table}"`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'DB error';
        bumpStat(node.id, { lastStatus: msg }, 0, 0, 1);
        pushLog({
          nodeId: node.id,
          nodeLabel: node.label,
          targetType: 'db',
          status: 'error',
          summary: `DB ingest error: ${msg}`,
        });
      }
    } else if (node.type === 'ingest_http') {
      const t0 = Date.now();
      try {
        let headers: Record<string, string> = {};
        if (node.config.httpHeadersJson) {
          try {
            headers = JSON.parse(node.config.httpHeadersJson) as Record<string, string>;
          } catch {
            // ignore malformed header json
          }
        }
        const useEcho = node.config.httpUseEcho || !node.config.httpUrl?.trim();
        const res = await fetch('/api/ingest/http', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: node.config.httpUrl,
            method: node.config.httpMethod || 'POST',
            headers,
            useLocalEcho: useEcho,
            payload: records.length === 1 ? records[0].fields : records.map((r) => r.fields),
          }),
        });
        const data = (await res.json()) as { ok?: boolean; status?: number; latencyMs?: number; error?: string };
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${data.status}`);
        bumpStat(node.id, { lastStatus: `HTTP ${data.status ?? 200}` }, 0, records.length);
        pushLog({
          nodeId: node.id,
          nodeLabel: node.label,
          targetType: 'http',
          status: 'ok',
          latencyMs: data.latencyMs ?? Date.now() - t0,
          summary: `${useEcho ? 'Local Echo' : node.config.httpUrl} · ${records.length} item(s)`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'HTTP error';
        bumpStat(node.id, { lastStatus: msg }, 0, 0, 1);
        pushLog({
          nodeId: node.id,
          nodeLabel: node.label,
          targetType: 'http',
          status: 'error',
          summary: `HTTP error: ${msg}`,
        });
      }
    } else if (node.type === 'ingest_mqtt') {
      const brokerUrl = node.config.mqttBroker?.trim() || '';
      const topicTemplate = node.config.mqttTopic?.trim() || 'serialrouter/telemetry';
      if (!brokerUrl) {
        bumpStat(node.id, { lastStatus: 'No broker URL' }, 0, 0, 1);
        return;
      }
      const latest = records[records.length - 1];
      const topic = interpolateTopic(topicTemplate, {
        target: latest.target || 'default',
        ...latest.fields,
      });
      try {
        const res = await fetch('/api/ingest/mqtt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brokerUrl,
            topic,
            qos: node.config.mqttQos ?? 0,
            retain: Boolean(node.config.mqttRetain),
            payload: records.length === 1 ? records[0].fields : records.map((r) => r.fields),
          }),
        });
        const data = (await res.json()) as { ok?: boolean; latencyMs?: number; bytes?: number; error?: string };
        if (!res.ok || !data.ok) throw new Error(data.error || 'MQTT publish failed');
        bumpStat(node.id, { lastStatus: `Pub ${data.bytes ?? 0}B` }, 0, records.length);
        pushLog({
          nodeId: node.id,
          nodeLabel: node.label,
          targetType: 'mqtt',
          status: 'ok',
          latencyMs: data.latencyMs,
          summary: `MQTT ${topic} (${data.bytes ?? 0} bytes)`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'MQTT error';
        bumpStat(node.id, { lastStatus: msg }, 0, 0, 1);
        pushLog({
          nodeId: node.id,
          nodeLabel: node.label,
          targetType: 'mqtt',
          status: 'error',
          summary: `MQTT error: ${msg}`,
        });
      }
    }
  }, [bumpStat, pushLog]);

  dispatchToNodeRef.current = (nodeId: string, records: ParsedRecord[]) => {
    const node = nodesRef.current.find((n) => n.id === nodeId);
    if (!node || !node.enabled || records.length === 0) return;

    bumpStat(node.id, {}, records.length, 0);

    if (node.type === 'serial_source') {
      bumpStat(node.id, { lastStatus: 'Streaming' }, 0, records.length);
      forwardDownstream(node.id, records);
      return;
    }

    if (node.type === 'split_fanout') {
      const mode = node.config.splitMode || 'clone_all';
      if (mode === 'split_field' && node.config.splitField) {
        const splitKey = node.config.splitField;
        const expanded: ParsedRecord[] = [];
        for (const rec of records) {
          const val = rec.fields[splitKey];
          if (typeof val === 'string' && val.includes(';')) {
            val.split(';').forEach((part, idx) => {
              expanded.push({
                ...rec,
                id: `${rec.id}-s${idx}`,
                target: `split_${idx + 1}`,
                fields: { ...rec.fields, [splitKey]: part.trim() },
              });
            });
          } else {
            expanded.push(rec);
          }
        }
        bumpStat(node.id, { lastStatus: `Split -> ${expanded.length}` }, 0, expanded.length);
        forwardDownstream(node.id, expanded);
      } else {
        bumpStat(node.id, { lastStatus: 'Fan-out' }, 0, records.length);
        forwardDownstream(node.id, records);
      }
      return;
    }

    if (node.type === 'filter_transform') {
      const expr = node.config.filterExpr?.trim();
      const selectFields = (node.config.selectFields || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      let passed: ParsedRecord[] = records;
      if (expr) {
        try {
          const fnBody = /^\s*return\b/.test(expr) ? expr : `return (${expr});`;
          const fn = new Function('record', fnBody) as (
            record: Record<string, unknown>
          ) => unknown;
          const next: ParsedRecord[] = [];
          for (const r of records) {
            const out = fn(r.fields);
            if (out && typeof out === 'object' && !Array.isArray(out)) {
              next.push({
                ...r,
                fields: out as ParsedRecord['fields'],
              });
            } else if (Boolean(out)) {
              next.push(r);
            }
          }
          passed = next;
        } catch {
          bumpStat(node.id, { lastStatus: 'Expr error' }, 0, 0, 1);
          return;
        }
      }

      if (selectFields.length > 0 && passed.length > 0) {
        passed = passed.map((r) => {
          const projected: ParsedRecord['fields'] = {};
          for (const key of selectFields) {
            if (key in r.fields) {
              projected[key] = r.fields[key];
            }
          }
          return { ...r, fields: projected };
        });
      }

      bumpStat(node.id, { lastStatus: `${passed.length}/${records.length} pass` }, 0, passed.length);
      forwardDownstream(node.id, passed);
      return;
    }

    if (node.type === 'batch_hold') {
      if (!batchBuffersRef.current[node.id]) {
        batchBuffersRef.current[node.id] = [];
      }
      const buf = batchBuffersRef.current[node.id];
      buf.push(...records);

      const batchMode = node.config.batchMode || 'count_or_time';
      const batchSize = Math.max(1, node.config.batchSize ?? 10);
      const holdMs = Math.max(200, node.config.holdMs ?? 3000);

      bumpStat(node.id, { heldCount: buf.length, lastStatus: `Holding ${buf.length}/${batchSize}` });

      if ((batchMode === 'count' || batchMode === 'count_or_time') && buf.length >= batchSize) {
        flushBatchNode(node);
        return;
      }

      if ((batchMode === 'time' || batchMode === 'count_or_time') && !batchTimersRef.current[node.id]) {
        batchTimersRef.current[node.id] = window.setTimeout(() => {
          flushBatchNode(node);
        }, holdMs);
      }
      return;
    }

    // Sink nodes
    void executeSink(node, records);
  };

  const ingestRecordsToPipeline = useCallback((records: ParsedRecord[]) => {
    if (!activeRef.current || records.length === 0) return;
    const sources = nodesRef.current.filter((n) => n.type === 'serial_source' && n.enabled);
    for (const src of sources) {
      dispatchToNodeRef.current(src.id, records);
    }
  }, []);

  const flushAllBatches = useCallback(() => {
    for (const node of nodesRef.current) {
      if (node.type === 'batch_hold') {
        flushBatchNode(node);
      }
    }
  }, [flushBatchNode]);

  const resetPipelineStats = useCallback(() => {
    statsRef.current = {};
    pulsesRef.current = {};
    logsBufRef.current = [];
    batchBuffersRef.current = {};
    Object.values(batchTimersRef.current).forEach((t) => window.clearTimeout(t));
    batchTimersRef.current = {};
    setNodeStats({});
    setEdgePulses({});
    setLogs([]);
  }, []);

  useEffect(() => {
    return () => {
      Object.values(batchTimersRef.current).forEach((t) => window.clearTimeout(t));
    };
  }, []);

  return {
    nodeStats,
    edgePulses,
    logs,
    ingestRecordsToPipeline,
    flushAllBatches,
    resetPipelineStats,
  };
}
