import { useState } from 'react';
import {
  Activity,
  Download,
  Pause,
  Play,
  Radar,
  Trash2,
} from 'lucide-react';
import { ProtocolMode, SerialConfig } from '../types/serial';
import { BaudScoreResult, STANDARD_BAUD_RATES } from '../utils/baudDetector';

interface SerialToolbarProps {
  config: SerialConfig;
  onUpdateConfig: (patch: Partial<SerialConfig>) => void;
  isConnected: boolean;
  portLabel: string;
  serialBlockedByPolicy: boolean;
  hasParsedRecords: boolean;
  hasFrames: boolean;
  isPaused: boolean;
  onTogglePause: () => void;
  onClear: () => void;
  onExportCsv: () => void;
  onAutoDetectBaud: () => void;
  autoDetectState: {
    running: boolean;
    currentBaud: number | null;
    results: BaudScoreResult[];
    winner: BaudScoreResult | null;
  };
  stats: {
    rxBytesPerSec: number;
    framesPerSec: number;
    totalFrames: number;
    totalBytes: number;
  };
  connectionError: string | null;
}

const PROTOCOL_OPTIONS: Array<{ id: ProtocolMode; label: string }> = [
  { id: 'raw', label: 'Raw Text' },
  { id: 'hex', label: 'Hex Dump' },
  { id: 'modbus', label: 'Modbus RTU' },
  { id: 'json', label: 'JSON / KV' },
];

export function SerialToolbar({
  config,
  onUpdateConfig,
  isConnected,
  portLabel,
  serialBlockedByPolicy,
  hasParsedRecords,
  hasFrames,
  isPaused,
  onTogglePause,
  onClear,
  onExportCsv,
  onAutoDetectBaud,
  autoDetectState,
  stats,
  connectionError,
}: SerialToolbarProps) {
  const [customBaud, setCustomBaud] = useState(false);
  const [customInput, setCustomInput] = useState(String(config.baudRate));

  return (
    <div className="shrink-0 border-b border-slate-200/80 dark:border-slate-800 bg-[#EEF2F9]/75 dark:bg-[#111827] px-4 py-2 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Baudrate + Auto-Detect + Framing + Protocol */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-2.5 py-1">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Baud</span>
            {customBaud ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const val = Number(customInput);
                  if (Number.isFinite(val) && val >= 300 && val <= 4000000) {
                    onUpdateConfig({ baudRate: Math.round(val) });
                  }
                  setCustomBaud(false);
                }}
                className="flex items-center gap-1"
              >
                <input
                  type="number"
                  min={300}
                  max={4000000}
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  className="w-20 text-xs font-mono bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none tabular-nums"
                  autoFocus
                />
                <button
                  type="submit"
                  className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 cursor-pointer"
                >
                  Set
                </button>
              </form>
            ) : (
              <select
                value={
                  STANDARD_BAUD_RATES.includes(config.baudRate as (typeof STANDARD_BAUD_RATES)[number])
                    ? config.baudRate
                    : 'custom'
                }
                onChange={(e) => {
                  if (e.target.value === 'custom') {
                    setCustomInput(String(config.baudRate));
                    setCustomBaud(true);
                  } else {
                    onUpdateConfig({ baudRate: Number(e.target.value) });
                  }
                }}
                className="text-xs font-mono font-medium bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none cursor-pointer tabular-nums"
                aria-label="Baudrate"
              >
                {STANDARD_BAUD_RATES.map((b) => (
                  <option key={b} value={b} className="bg-white dark:bg-slate-900">
                    {b.toLocaleString()}
                  </option>
                ))}
                <option value="custom" className="bg-white dark:bg-slate-900">
                  Custom ({config.baudRate})...
                </option>
              </select>
            )}
          </div>

          <button
            type="button"
            onClick={onAutoDetectBaud}
            disabled={!isConnected || autoDetectState.running}
            title={
              isConnected
                ? 'Scan standard baudrates on connected USB port'
                : 'Connect a USB Serial port first to auto-detect baudrate'
            }
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-sky-200 dark:border-sky-800/80 bg-sky-50/90 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Radar className={`w-3.5 h-3.5 ${autoDetectState.running ? 'animate-spin' : ''}`} />
            <span>
              {autoDetectState.running
                ? `Scanning ${autoDetectState.currentBaud ?? ''}...`
                : 'Auto-Detect Baud'}
            </span>
          </button>

          {/* Real Hardware Framing: DataBits / Parity / StopBits + Delimiter */}
          <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-2 py-1 text-xs">
            <select
              value={config.dataBits}
              onChange={(e) => onUpdateConfig({ dataBits: Number(e.target.value) as 7 | 8 })}
              className="font-mono text-[11px] bg-transparent text-slate-700 dark:text-slate-300 focus:outline-none cursor-pointer"
              title="Data Bits"
              aria-label="Data bits"
            >
              <option value={8} className="bg-white dark:bg-slate-900">8</option>
              <option value={7} className="bg-white dark:bg-slate-900">7</option>
            </select>
            <select
              value={config.parity}
              onChange={(e) => onUpdateConfig({ parity: e.target.value as SerialConfig['parity'] })}
              className="font-mono text-[11px] bg-transparent text-slate-700 dark:text-slate-300 focus:outline-none cursor-pointer"
              title="Parity"
              aria-label="Parity"
            >
              <option value="none" className="bg-white dark:bg-slate-900">N</option>
              <option value="even" className="bg-white dark:bg-slate-900">E</option>
              <option value="odd" className="bg-white dark:bg-slate-900">O</option>
            </select>
            <select
              value={config.stopBits}
              onChange={(e) => onUpdateConfig({ stopBits: Number(e.target.value) as 1 | 2 })}
              className="font-mono text-[11px] bg-transparent text-slate-700 dark:text-slate-300 focus:outline-none cursor-pointer"
              title="Stop Bits"
              aria-label="Stop bits"
            >
              <option value={1} className="bg-white dark:bg-slate-900">1</option>
              <option value={2} className="bg-white dark:bg-slate-900">2</option>
            </select>
            <span className="text-slate-300 dark:text-slate-700 px-0.5">/</span>
            <select
              value={config.delimiter}
              onChange={(e) => onUpdateConfig({ delimiter: e.target.value })}
              className="font-mono text-[11px] bg-transparent text-slate-700 dark:text-slate-300 focus:outline-none cursor-pointer"
              title="Line / Packet Delimiter"
              aria-label="Packet delimiter"
            >
              <option value={'\n'} className="bg-white dark:bg-slate-900">LF (\n)</option>
              <option value={'\r\n'} className="bg-white dark:bg-slate-900">CRLF</option>
              <option value={';'} className="bg-white dark:bg-slate-900">Semi (;)</option>
              <option value={''} className="bg-white dark:bg-slate-900">Idle 18ms</option>
            </select>
          </div>

          {/* Protocol Mode Segmented Control */}
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg">
            {PROTOCOL_OPTIONS.map((opt) => {
              const active = config.protocolMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateConfig({ protocolMode: opt.id })}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Stream Controls + Real Throughput */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePause}
            disabled={!isConnected}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            {isPaused ? <Play className="w-3.5 h-3.5 text-emerald-600" /> : <Pause className="w-3.5 h-3.5 text-amber-600" />}
            <span>{isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            onClick={onExportCsv}
            disabled={!hasParsedRecords}
            title={hasParsedRecords ? 'Export parsed records as CSV' : 'No parsed records to export'}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={onClear}
            disabled={!hasFrames && !hasParsedRecords}
            title="Clear serial & parsed buffers"
            className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <div className="hidden xl:flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
            <Activity className={`w-3.5 h-3.5 ${isConnected ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
            <span>{isConnected ? portLabel || 'USB Connected' : 'Disconnected'}</span>
            {isConnected && (
              <>
                <span aria-hidden="true">·</span>
                <span>{stats.framesPerSec} fps</span>
                <span aria-hidden="true">·</span>
                <span>{(stats.rxBytesPerSec / 1024).toFixed(1)} KB/s</span>
              </>
            )}
          </div>
        </div>
      </div>

      {(connectionError || serialBlockedByPolicy) && !isConnected && (
        <div className="text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-md px-3 py-2">
          {connectionError ||
            'Web Serial API (USB) diblokir oleh Permissions Policy di dalam iframe preview. Jalankan SerialRouter secara lokal (http://localhost:3000) atau deploy sebagai aplikasi standalone di Chrome/Edge untuk memunculkan popup izin USB Serial.'}
        </div>
      )}

      {(autoDetectState.running || autoDetectState.winner) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-900/60 rounded-md px-3 py-1.5 text-slate-700 dark:text-slate-300">
          {autoDetectState.running ? (
            <span className="font-mono tabular-nums">
              Probing hardware baudrate {autoDetectState.currentBaud?.toLocaleString()} bps ({autoDetectState.results.length} checked)...
            </span>
          ) : autoDetectState.winner ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-sky-800 dark:text-sky-300">
                Detected {autoDetectState.winner.baudRate.toLocaleString()} baud
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Confidence {autoDetectState.winner.score}% ({autoDetectState.winner.protocolHint.toUpperCase()})
              </span>
              {autoDetectState.winner.samplePreview && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-500 dark:text-slate-400 truncate max-w-md">
                    {autoDetectState.winner.samplePreview}
                  </span>
                </>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
