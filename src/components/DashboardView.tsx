import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  GripVertical,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { DashboardWidget, ParsedRecord, WidgetType } from '../types/serial';

interface DashboardViewProps {
  widgets: DashboardWidget[];
  onChangeWidgets: (widgets: DashboardWidget[]) => void;
  parsedRecords: ParsedRecord[];
  theme: 'light' | 'dark';
  onOpenAiDashboard: () => void;
}

const CHANNEL_PALETTE = [
  '#5B6EE1',
  '#0EA5E9',
  '#10B981',
  '#8B5CF6',
  '#F59E0B',
  '#EC4899',
];

function SerialPlotterCanvas({
  records,
  channels,
  maxPoints,
  theme,
  frozen,
  onToggleFrozen,
}: {
  records: ParsedRecord[];
  channels: string[];
  maxPoints: number;
  theme: 'light' | 'dark';
  frozen: boolean;
  onToggleFrozen: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hiddenChannels, setHiddenChannels] = useState<Record<string, boolean>>({});
  const [canvasTick, setCanvasTick] = useState(0);
  const frozenSnapshotRef = useRef<ParsedRecord[]>([]);

  const activeRecords = frozen ? frozenSnapshotRef.current : records;
  if (!frozen) {
    frozenSnapshotRef.current = records;
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      setCanvasTick((t) => t + 1);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const detectedChannels = useMemo(() => {
    const sample = activeRecords.slice(-25);
    const numericKeys = new Set<string>();
    for (const r of sample) {
      for (const [k, v] of Object.entries(r.fields)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          numericKeys.add(k);
        }
      }
    }
    const matchingConfigured = channels.filter((c) => numericKeys.has(c));
    return matchingConfigured.length > 0 ? matchingConfigured : Array.from(numericKeys).slice(0, 6);
  }, [channels, activeRecords]);

  const series = useMemo(() => activeRecords.slice(-maxPoints), [activeRecords, maxPoints]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(300, Math.floor(rect.width));
    const height = Math.max(120, Math.floor(rect.height));

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const padLeft = 48;
    const padRight = 16;
    const padTop = 14;
    const padBottom = 22;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const activeChannels = detectedChannels.filter((c) => !hiddenChannels[c]);

    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const row of series) {
      for (const ch of activeChannels) {
        const val = row.fields[ch];
        if (typeof val === 'number' && Number.isFinite(val)) {
          if (val < minVal) minVal = val;
          if (val > maxVal) maxVal = val;
        }
      }
    }

    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
      minVal = 0;
      maxVal = 100;
    } else if (minVal === maxVal) {
      minVal -= 5;
      maxVal += 5;
    } else {
      const span = maxVal - minVal;
      minVal -= span * 0.1;
      maxVal += span * 0.1;
    }

    const gridColor = theme === 'dark' ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.14)';
    const textColor = theme === 'dark' ? '#94A3B8' : '#64748B';
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillStyle = textColor;
    ctx.textAlign = 'right';

    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const y = padTop + (plotH * i) / steps;
      const val = maxVal - ((maxVal - minVal) * i) / steps;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();
      ctx.fillText(val.toFixed(1), padLeft - 6, y + 3.5);
    }

    if (series.length >= 2) {
      activeChannels.forEach((ch) => {
        const colorIdx = detectedChannels.indexOf(ch);
        ctx.strokeStyle = CHANNEL_PALETTE[colorIdx % CHANNEL_PALETTE.length];
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        let started = false;
        series.forEach((row, idx) => {
          const val = row.fields[ch];
          if (typeof val !== 'number' || !Number.isFinite(val)) return;
          const x = padLeft + (idx / Math.max(1, series.length - 1)) * plotW;
          const y = padTop + ((maxVal - val) / (maxVal - minVal)) * plotH;
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        });
        ctx.stroke();
      });
    }

    ctx.restore();
  }, [detectedChannels, hiddenChannels, series, theme, canvasTick]);

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {detectedChannels.length === 0 ? (
            <span className="text-slate-400">Waiting for numeric serial fields...</span>
          ) : (
            detectedChannels.map((ch, idx) => {
              const hidden = Boolean(hiddenChannels[ch]);
              const latest = series[series.length - 1]?.fields[ch];
              return (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setHiddenChannels((prev) => ({ ...prev, [ch]: !prev[ch] }))}
                  className={`flex items-center gap-1.5 font-mono text-xs cursor-pointer transition-opacity ${
                    hidden ? 'opacity-40 line-through' : 'opacity-100'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: CHANNEL_PALETTE[idx % CHANNEL_PALETTE.length] }}
                  />
                  <span className="text-slate-700 dark:text-slate-200">{ch}</span>
                  {typeof latest === 'number' && (
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      {latest.toFixed(2)}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
        <button
          type="button"
          onClick={onToggleFrozen}
          className="flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          {frozen ? <Play className="w-3 h-3 text-emerald-600" /> : <Pause className="w-3 h-3 text-amber-600" />}
          <span>{frozen ? 'Unfreeze' : 'Freeze'}</span>
        </button>
      </div>
      <div className="relative flex-1 min-h-[160px] w-full">
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>
    </div>
  );
}

function RadialGaugeCard({
  value,
  min = 0,
  max = 100,
  unit = '',
  warnThreshold,
  critThreshold,
}: {
  value: number | null;
  min?: number;
  max?: number;
  unit?: string;
  warnThreshold?: number;
  critThreshold?: number;
}) {
  const num = value ?? min;
  const pct = Math.max(0, Math.min(1, (num - min) / Math.max(1e-6, max - min)));
  const radius = 54;
  const circumference = Math.PI * radius;
  const strokeDashoffset = circumference * (1 - pct);

  let statusLabel = value === null ? 'No Data' : 'Nominal';
  let strokeColor = '#5B6EE1';
  let statusTextClass = value === null ? 'text-slate-400' : 'text-emerald-600 dark:text-emerald-400';

  if (value !== null) {
    if (critThreshold !== undefined && num >= critThreshold) {
      statusLabel = 'Critical';
      strokeColor = '#DC2626';
      statusTextClass = 'text-rose-600 dark:text-rose-400';
    } else if (warnThreshold !== undefined && num >= warnThreshold) {
      statusLabel = 'Warning';
      strokeColor = '#D97706';
      statusTextClass = 'text-amber-600 dark:text-amber-400';
    }
  }

  return (
    <div className="flex flex-col items-center justify-center py-2">
      <svg viewBox="0 0 140 86" className="w-44 h-28 overflow-visible">
        <path
          d="M 16 74 A 54 54 0 0 1 124 74"
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          strokeLinecap="round"
          className="text-slate-200 dark:text-slate-800"
        />
        <path
          d="M 16 74 A 54 54 0 0 1 124 74"
          fill="none"
          stroke={strokeColor}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 180ms ease-out, stroke 180ms ease-out' }}
        />
        <text
          x="70"
          y="62"
          textAnchor="middle"
          className="fill-slate-900 dark:fill-slate-100 font-mono text-xl font-semibold tabular-nums"
        >
          {value !== null ? value.toFixed(1) : '—'}
        </text>
        <text
          x="70"
          y="78"
          textAnchor="middle"
          className="fill-slate-500 dark:fill-slate-400 font-sans text-[11px]"
        >
          {unit}
        </text>
      </svg>
      <div className="flex items-center gap-3 text-xs mt-1">
        <span className="text-slate-400 font-mono tabular-nums">{min}</span>
        <span className={`font-medium ${statusTextClass}`}>{statusLabel}</span>
        <span className="text-slate-400 font-mono tabular-nums">{max}</span>
      </div>
    </div>
  );
}

export function DashboardView({
  widgets,
  onChangeWidgets,
  parsedRecords,
  theme,
  onOpenAiDashboard,
}: DashboardViewProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingWidgetId, setEditingWidgetId] = useState<string | null>(null);
  const [frozenPlots, setFrozenPlots] = useState<Record<string, boolean>>({});
  const [draggedWidgetId, setDraggedWidgetId] = useState<string | null>(null);
  const [dragArmedId, setDragArmedId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [newType, setNewType] = useState<WidgetType>('gauge');
  const [newTitle, setNewTitle] = useState('');
  const [newField, setNewField] = useState('');
  const [newUnit, setNewUnit] = useState('');

  const resizeRef = useRef<{
    widgetId: string;
    startY: number;
    origHeight: number;
  } | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const active = resizeRef.current;
      if (!active) return;
      const deltaY = e.clientY - active.startY;
      const nextHeight = Math.max(160, Math.min(760, Math.round(active.origHeight + deltaY)));
      onChangeWidgets(
        widgets.map((w) => (w.id === active.widgetId ? { ...w, height: nextHeight } : w))
      );
    };
    const handlePointerUp = () => {
      resizeRef.current = null;
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [widgets, onChangeWidgets]);

  const latestRecord = parsedRecords[parsedRecords.length - 1];

  const availableNumericFields = useMemo(() => {
    const keys = new Set<string>();
    parsedRecords.slice(-20).forEach((r) => {
      Object.entries(r.fields).forEach(([k, v]) => {
        if (typeof v === 'number') keys.add(k);
      });
    });
    return Array.from(keys);
  }, [parsedRecords]);

  const handleAddWidget = () => {
    const field = newField.trim() || availableNumericFields[0] || 'temp';
    const title = newTitle.trim() || `${field} (${newType})`;
    const widget: DashboardWidget = {
      id: `w-${Date.now()}`,
      type: newType,
      title,
      colSpan: newType === 'plotter' || newType === 'table' ? 4 : 1,
      config: {
        field,
        channels: newType === 'plotter' ? availableNumericFields : undefined,
        unit: newUnit.trim(),
        min: 0,
        max: 100,
        maxPoints: 120,
        statusFields: newType === 'status' ? [] : undefined,
      },
    };
    onChangeWidgets([...widgets, widget]);
    setShowAddForm(false);
    setNewTitle('');
    setNewField('');
    setNewUnit('');
  };

  const updateWidget = (id: string, updater: (w: DashboardWidget) => DashboardWidget) => {
    onChangeWidgets(widgets.map((w) => (w.id === id ? updater(w) : w)));
  };

  const moveWidgetBy = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= widgets.length) return;
    const copy = [...widgets];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    onChangeWidgets(copy);
  };

  const reorderWidgetTo = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const fromIdx = widgets.findIndex((w) => w.id === sourceId);
    const toIdx = widgets.findIndex((w) => w.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const copy = [...widgets];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    onChangeWidgets(copy);
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
            Live Telemetry Dashboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Dynamic plotters, gauges, coil/alarm indicators, and tabular streams bound strictly to parsed serial frames
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenAiDashboard}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer"
          >
            <Bot className="w-4 h-4" />
            <span>Generate from Prompt / Sketch</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Widget</span>
          </button>
        </div>
      </div>

      {/* Add Widget Panel */}
      {showAddForm && (
        <div className="p-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500 dark:text-slate-400">Widget Type</span>
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as WidgetType)}
              className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="plotter">Serial Plotter</option>
              <option value="gauge">Radial Gauge</option>
              <option value="kpi">KPI Readout</option>
              <option value="status">Status Indicators</option>
              <option value="table">Live Data Table</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500 dark:text-slate-400">Title</span>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Motor Voltage"
              className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500 dark:text-slate-400">Field Key</span>
            <input
              type="text"
              value={newField}
              onChange={(e) => setNewField(e.target.value)}
              placeholder={availableNumericFields[0] || 'temp'}
              className="px-3 py-1.5 rounded-lg font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-500 dark:text-slate-400">Unit</span>
            <input
              type="text"
              value={newUnit}
              onChange={(e) => setNewUnit(e.target.value)}
              placeholder="°C, V, A"
              className="w-24 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </label>
          <button
            type="button"
            onClick={handleAddWidget}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
          >
            Create
          </button>
        </div>
      )}

      {/* Clean functional notice when no live serial data has arrived yet */}
      {parsedRecords.length === 0 && (
        <div className="px-4 py-3 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
          Waiting for parsed serial frames from a connected USB Serial / RS485 port. Widgets below will update automatically as real data streams in.
        </div>
      )}

      {/* 4-Column Responsive Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        {widgets.map((widget, widgetIndex) => {
          const spanClass =
            widget.colSpan === 4
              ? 'xl:col-span-4 md:col-span-2'
              : widget.colSpan === 3
                ? 'xl:col-span-3 md:col-span-2'
                : widget.colSpan === 2
                  ? 'xl:col-span-2'
                  : 'xl:col-span-1';

          const isEditing = editingWidgetId === widget.id;
          const isDropTarget = dropTargetId === widget.id && draggedWidgetId !== widget.id;
          const isDragging = draggedWidgetId === widget.id;

          return (
            <div
              key={widget.id}
              ref={(el) => {
                cardRefs.current[widget.id] = el;
              }}
              draggable={dragArmedId === widget.id}
              onDragStart={(e) => {
                setDraggedWidgetId(widget.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', widget.id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dropTargetId !== widget.id) {
                  setDropTargetId(widget.id);
                }
              }}
              onDragLeave={() => {
                if (dropTargetId === widget.id) {
                  setDropTargetId(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const sourceId = draggedWidgetId || e.dataTransfer.getData('text/plain');
                if (sourceId) {
                  reorderWidgetTo(sourceId, widget.id);
                }
                setDraggedWidgetId(null);
                setDragArmedId(null);
                setDropTargetId(null);
              }}
              onDragEnd={() => {
                setDraggedWidgetId(null);
                setDragArmedId(null);
                setDropTargetId(null);
              }}
              style={widget.height ? { height: `${widget.height}px` } : undefined}
              className={`${spanClass} relative p-4 pb-3 rounded-xl bg-white dark:bg-[#0F172A] border flex flex-col gap-3 transition-shadow ${
                isDropTarget
                  ? 'border-indigo-500 ring-2 ring-indigo-500/40'
                  : 'border-slate-200/90 dark:border-slate-800'
              } ${isDragging ? 'opacity-50' : ''}`}
            >
              <div className="flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    onMouseEnter={() => setDragArmedId(widget.id)}
                    onMouseDown={() => setDragArmedId(widget.id)}
                    onMouseLeave={() => {
                      if (!draggedWidgetId) setDragArmedId(null);
                    }}
                    title="Drag card to relocate"
                    className="p-0.5 -ml-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing shrink-0"
                  >
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {widget.title}
                  </h3>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={widgetIndex === 0}
                    onClick={() => moveWidgetBy(widgetIndex, -1)}
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 cursor-pointer"
                    title="Move card earlier"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={widgetIndex === widgets.length - 1}
                    onClick={() => moveWidgetBy(widgetIndex, 1)}
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 cursor-pointer"
                    title="Move card later"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingWidgetId(isEditing ? null : widget.id)}
                    className={`p-1 transition-colors cursor-pointer ${
                      isEditing ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                    title="Configure widget"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeWidgets(widgets.filter((w) => w.id !== widget.id))}
                    className="p-1 text-slate-400 hover:text-rose-500 transition-colors cursor-pointer"
                    title="Remove widget"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Per-widget live configuration panel */}
              {isEditing && (
                <div className="shrink-0 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2 text-[11px] max-h-56 overflow-y-auto">
                  <label className="col-span-2 flex flex-col gap-1">
                    <span className="text-slate-500 dark:text-slate-400">Title</span>
                    <input
                      type="text"
                      value={widget.title}
                      onChange={(e) =>
                        updateWidget(widget.id, (w) => ({ ...w, title: e.target.value }))
                      }
                      className="px-2 py-1 rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-slate-500 dark:text-slate-400">Column Span</span>
                    <select
                      value={widget.colSpan}
                      onChange={(e) =>
                        updateWidget(widget.id, (w) => ({
                          ...w,
                          colSpan: Number(e.target.value) as 1 | 2 | 3 | 4,
                        }))
                      }
                      className="px-2 py-1 rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                    >
                      <option value={1}>1 col</option>
                      <option value={2}>2 cols</option>
                      <option value={3}>3 cols</option>
                      <option value={4}>4 cols (Full)</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-slate-500 dark:text-slate-400">Height (px)</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={160}
                        max={760}
                        step={10}
                        value={widget.height ?? ''}
                        placeholder="Auto"
                        onChange={(e) =>
                          updateWidget(widget.id, (w) => ({
                            ...w,
                            height:
                              e.target.value === ''
                                ? undefined
                                : Math.max(160, Math.min(760, Number(e.target.value))),
                          }))
                        }
                        className="w-full px-2 py-1 font-mono rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                      />
                      {widget.height !== undefined && (
                        <button
                          type="button"
                          onClick={() =>
                            updateWidget(widget.id, (w) => ({ ...w, height: undefined }))
                          }
                          className="px-1.5 py-1 rounded bg-slate-200/80 dark:bg-slate-800 text-[10px] text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                        >
                          Auto
                        </button>
                      )}
                    </div>
                  </label>

                  {(widget.type === 'gauge' || widget.type === 'kpi') && (
                    <>
                      <label className="flex flex-col gap-1">
                        <span className="text-slate-500 dark:text-slate-400">Field Key</span>
                        <input
                          type="text"
                          value={widget.config.field || ''}
                          onChange={(e) =>
                            updateWidget(widget.id, (w) => ({
                              ...w,
                              config: { ...w.config, field: e.target.value },
                            }))
                          }
                          className="px-2 py-1 font-mono rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-slate-500 dark:text-slate-400">Unit</span>
                        <input
                          type="text"
                          value={widget.config.unit || ''}
                          onChange={(e) =>
                            updateWidget(widget.id, (w) => ({
                              ...w,
                              config: { ...w.config, unit: e.target.value },
                            }))
                          }
                          className="px-2 py-1 rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                        />
                      </label>
                    </>
                  )}

                  {widget.type === 'gauge' && (
                    <>
                      <label className="flex flex-col gap-1">
                        <span className="text-slate-500 dark:text-slate-400">Min / Max</span>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            value={widget.config.min ?? 0}
                            onChange={(e) =>
                              updateWidget(widget.id, (w) => ({
                                ...w,
                                config: { ...w.config, min: Number(e.target.value) },
                              }))
                            }
                            className="w-1/2 px-2 py-1 font-mono rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                          />
                          <input
                            type="number"
                            value={widget.config.max ?? 100}
                            onChange={(e) =>
                              updateWidget(widget.id, (w) => ({
                                ...w,
                                config: { ...w.config, max: Number(e.target.value) },
                              }))
                            }
                            className="w-1/2 px-2 py-1 font-mono rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                          />
                        </div>
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-slate-500 dark:text-slate-400">Warn / Crit</span>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            value={widget.config.warnThreshold ?? ''}
                            placeholder="Warn"
                            onChange={(e) =>
                              updateWidget(widget.id, (w) => ({
                                ...w,
                                config: {
                                  ...w.config,
                                  warnThreshold: e.target.value === '' ? undefined : Number(e.target.value),
                                },
                              }))
                            }
                            className="w-1/2 px-2 py-1 font-mono rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                          />
                          <input
                            type="number"
                            value={widget.config.critThreshold ?? ''}
                            placeholder="Crit"
                            onChange={(e) =>
                              updateWidget(widget.id, (w) => ({
                                ...w,
                                config: {
                                  ...w.config,
                                  critThreshold: e.target.value === '' ? undefined : Number(e.target.value),
                                },
                              }))
                            }
                            className="w-1/2 px-2 py-1 font-mono rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                          />
                        </div>
                      </label>
                    </>
                  )}

                  {widget.type === 'plotter' && (
                    <>
                      <label className="flex flex-col gap-1">
                        <span className="text-slate-500 dark:text-slate-400">Window Points</span>
                        <input
                          type="number"
                          min={20}
                          max={600}
                          value={widget.config.maxPoints ?? 120}
                          onChange={(e) =>
                            updateWidget(widget.id, (w) => ({
                              ...w,
                              config: { ...w.config, maxPoints: Number(e.target.value) },
                            }))
                          }
                          className="px-2 py-1 font-mono rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                        />
                      </label>
                      <label className="col-span-2 flex flex-col gap-1">
                        <span className="text-slate-500 dark:text-slate-400">Channels (comma-separated)</span>
                        <input
                          type="text"
                          value={(widget.config.channels || []).join(',')}
                          onChange={(e) =>
                            updateWidget(widget.id, (w) => ({
                              ...w,
                              config: {
                                ...w.config,
                                channels: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              },
                            }))
                          }
                          className="px-2 py-1 font-mono rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                        />
                      </label>
                    </>
                  )}

                  {widget.type === 'status' && (
                    <label className="col-span-2 flex flex-col gap-1">
                      <span className="text-slate-500 dark:text-slate-400">Status Fields (comma-separated)</span>
                      <input
                        type="text"
                        value={(widget.config.statusFields || []).join(',')}
                        onChange={(e) =>
                          updateWidget(widget.id, (w) => ({
                            ...w,
                            config: {
                              ...w.config,
                              statusFields: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            },
                          }))
                        }
                        className="px-2 py-1 font-mono rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                      />
                    </label>
                  )}

                  {widget.type === 'table' && (
                    <label className="col-span-2 flex flex-col gap-1">
                      <span className="text-slate-500 dark:text-slate-400">Columns (leave blank for auto)</span>
                      <input
                        type="text"
                        value={(widget.config.columns || []).join(',')}
                        onChange={(e) =>
                          updateWidget(widget.id, (w) => ({
                            ...w,
                            config: {
                              ...w.config,
                              columns: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            },
                          }))
                        }
                        className="px-2 py-1 font-mono rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                      />
                    </label>
                  )}
                </div>
              )}

              {widget.type === 'plotter' && (
                <SerialPlotterCanvas
                  records={parsedRecords}
                  channels={widget.config.channels || []}
                  maxPoints={widget.config.maxPoints || 120}
                  theme={theme}
                  frozen={Boolean(frozenPlots[widget.id])}
                  onToggleFrozen={() =>
                    setFrozenPlots((prev) => ({ ...prev, [widget.id]: !prev[widget.id] }))
                  }
                />
              )}

              {widget.type === 'gauge' && (
                <RadialGaugeCard
                  value={
                    widget.config.field && typeof latestRecord?.fields[widget.config.field] === 'number'
                      ? (latestRecord.fields[widget.config.field] as number)
                      : null
                  }
                  min={widget.config.min ?? 0}
                  max={widget.config.max ?? 100}
                  unit={widget.config.unit}
                  warnThreshold={widget.config.warnThreshold}
                  critThreshold={widget.config.critThreshold}
                />
              )}

              {widget.type === 'kpi' && (() => {
                const key = widget.config.field || '';
                const vals = parsedRecords
                  .slice(-80)
                  .map((r) => r.fields[key])
                  .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
                const current = vals.length ? vals[vals.length - 1] : null;
                const minV = vals.length ? Math.min(...vals) : null;
                const maxV = vals.length ? Math.max(...vals) : null;
                const avgV = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
                return (
                  <div className="flex flex-col justify-between flex-1 gap-3 py-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-3xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {current !== null ? current.toLocaleString() : '—'}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {widget.config.unit}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono tabular-nums">
                      <div>
                        <div className="text-slate-400">Min</div>
                        <div className="text-slate-700 dark:text-slate-300">
                          {minV !== null ? minV.toFixed(1) : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Avg</div>
                        <div className="text-slate-700 dark:text-slate-300">
                          {avgV !== null ? avgV.toFixed(1) : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Max</div>
                        <div className="text-slate-700 dark:text-slate-300">
                          {maxV !== null ? maxV.toFixed(1) : '—'}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {widget.type === 'status' && (() => {
                const candidateFields =
                  widget.config.statusFields?.filter(
                    (f) => latestRecord && f in latestRecord.fields
                  ) || [];
                const detectedBooleans = latestRecord
                  ? Object.entries(latestRecord.fields)
                      .filter(([, v]) => typeof v === 'boolean')
                      .map(([k]) => k)
                  : [];
                const fieldsToShow = candidateFields.length > 0 ? candidateFields : detectedBooleans;

                return (
                  <div className="space-y-2.5 py-1">
                    {fieldsToShow.length === 0 ? (
                      <div className="text-xs text-slate-400">No boolean status flags in stream</div>
                    ) : (
                      fieldsToShow.map((field) => {
                        const val = Boolean(latestRecord?.fields[field]);
                        const isAlarm = field.toLowerCase().includes('over') || field.toLowerCase().includes('alarm');
                        return (
                          <div
                            key={field}
                            className="flex items-center justify-between py-1.5 border-b last:border-b-0 border-slate-100 dark:border-slate-800 text-xs"
                          >
                            <span className="font-mono text-slate-700 dark:text-slate-300">{field}</span>
                            <span
                              className={`flex items-center gap-1 font-medium ${
                                val
                                  ? isAlarm
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {val ? (
                                isAlarm ? (
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                ) : (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                )
                              ) : null}
                              <span>{val ? (isAlarm ? 'Triggered' : 'Active') : 'Standby'}</span>
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })()}

              {widget.type === 'table' && (() => {
                const rows = parsedRecords.slice(-15).reverse();
                const cols =
                  widget.config.columns && widget.config.columns.length > 0
                    ? widget.config.columns
                    : Array.from(
                        new Set(rows.flatMap((r) => Object.keys(r.fields)))
                      );
                return (
                  <div className={`overflow-auto flex-1 min-h-0 ${widget.height ? '' : 'max-h-60'}`}>
                    {rows.length === 0 ? (
                      <div className="text-xs text-slate-400 py-4 text-center">No parsed rows yet</div>
                    ) : (
                      <table className="w-full text-left text-xs font-mono tabular-nums border-collapse">
                        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <tr>
                            <th className="py-2 pr-3">Frame</th>
                            {cols.map((c) => (
                              <th key={c} className="py-2 pr-3 whitespace-nowrap">
                                {c}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          {rows.map((r) => (
                            <tr key={r.id}>
                              <td className="py-1.5 pr-3 text-slate-400">#{r.frameId}</td>
                              {cols.map((c) => (
                                <td key={c} className="py-1.5 pr-3 text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                  {r.fields[c] !== undefined && r.fields[c] !== null ? String(r.fields[c]) : '—'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                );
              })()}

              {/* Bottom-edge vertical height resize handle */}
              <div
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const cardEl = cardRefs.current[widget.id];
                  const currentH = widget.height ?? (cardEl ? cardEl.getBoundingClientRect().height : 240);
                  resizeRef.current = {
                    widgetId: widget.id,
                    startY: e.clientY,
                    origHeight: currentH,
                  };
                }}
                title="Drag vertically to resize card height"
                className="shrink-0 -mx-2 -mb-1 h-2.5 flex items-center justify-center cursor-ns-resize group select-none"
              >
                <span className="w-10 h-1 rounded-full bg-slate-200 dark:bg-slate-700 group-hover:bg-indigo-400 dark:group-hover:bg-indigo-500 transition-colors" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
