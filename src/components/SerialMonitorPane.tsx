import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Search, Send, Usb } from 'lucide-react';
import { GrantedPortInfo, SerialPortLike } from '../hooks/useSerialEngine';
import { ProtocolMode, SerialFrame } from '../types/serial';
import { buildModbusReadRequest, bytesToHex, hexStringToBytes } from '../utils/modbus';

interface SerialMonitorPaneProps {
  frames: SerialFrame[];
  protocolMode: ProtocolMode;
  isConnected: boolean;
  webSerialSupported: boolean;
  serialBlockedByPolicy: boolean;
  grantedPorts: GrantedPortInfo[];
  onConnectUsb: () => void;
  onConnectGrantedPort: (port: SerialPortLike) => void;
  onSendTx: (bytes: Uint8Array) => Promise<void>;
}

type ViewDisplayMode = 'auto' | 'ascii' | 'hex' | 'modbus';

function formatTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

export function SerialMonitorPane({
  frames,
  protocolMode,
  isConnected,
  webSerialSupported,
  serialBlockedByPolicy,
  grantedPorts,
  onConnectUsb,
  onConnectGrantedPort,
  onSendTx,
}: SerialMonitorPaneProps) {
  const [displayMode, setDisplayMode] = useState<ViewDisplayMode>('auto');
  const [search, setSearch] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [txMode, setTxMode] = useState<'ascii' | 'hex' | 'modbus'>('ascii');
  const [txInput, setTxInput] = useState('');
  const [lineEnding, setLineEnding] = useState<'\\n' | '\\r\\n' | 'none'>('\\n');

  const [mbSlave, setMbSlave] = useState(1);
  const [mbFc, setMbFc] = useState<1 | 2 | 3 | 4 | 6>(3);
  const [mbAddr, setMbAddr] = useState(0);
  const [mbCount, setMbCount] = useState(5);

  const listRef = useRef<HTMLDivElement | null>(null);

  const visibleFrames = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? frames.filter(
          (f) =>
            f.text.toLowerCase().includes(q) ||
            f.hex.toLowerCase().includes(q) ||
            (f.modbus?.functionName.toLowerCase().includes(q) ?? false)
        )
      : frames;
    return filtered.slice(-250);
  }, [frames, search]);

  useEffect(() => {
    if (autoScroll && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [visibleFrames, autoScroll]);

  const effectiveMode =
    displayMode === 'auto'
      ? protocolMode === 'modbus'
        ? 'modbus'
        : protocolMode === 'hex'
          ? 'hex'
          : 'ascii'
      : displayMode;

  const handleSend = async () => {
    if (!isConnected) return;
    if (txMode === 'modbus') {
      const frame = buildModbusReadRequest(mbSlave, mbFc, mbAddr, mbCount);
      await onSendTx(frame);
      return;
    }
    if (!txInput.trim()) return;
    if (txMode === 'hex') {
      const bytes = hexStringToBytes(txInput);
      if (bytes.length > 0) await onSendTx(bytes);
    } else {
      const suffix = lineEnding === '\\n' ? '\n' : lineEnding === '\\r\\n' ? '\r\n' : '';
      await onSendTx(new TextEncoder().encode(txInput + suffix));
    }
    setTxInput('');
  };

  return (
    <section className="flex flex-col h-full min-h-0 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
      {/* Pane Header */}
      <div className="shrink-0 px-3.5 py-2.5 border-b border-slate-200/80 dark:border-slate-800 bg-[#F8FAFD] dark:bg-[#131C31] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
            Serial Monitor Stream
          </h2>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {frames.length.toLocaleString()} frames
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter RX/TX..."
              className="pl-7 pr-2.5 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 w-36"
            />
          </div>

          <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md">
            {(['auto', 'ascii', 'hex', 'modbus'] as ViewDisplayMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDisplayMode(m)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer uppercase ${
                  displayMode === m
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAutoScroll((v) => !v)}
            title="Toggle Auto-Scroll"
            className={`p-1.5 rounded-md border text-xs transition-colors cursor-pointer ${
              autoScroll
                ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500'
            }`}
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Console Body */}
      <div
        ref={listRef}
        className="flex-1 min-h-0 overflow-y-auto font-mono text-xs bg-[#FAFBFD] dark:bg-[#0B1120] divide-y divide-slate-100 dark:divide-slate-800/60"
      >
        {visibleFrames.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
            <div className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center mb-3">
              <Usb className="w-5 h-5 text-indigo-500" />
            </div>
            <h3 className="font-display text-sm font-semibold text-slate-800 dark:text-slate-100 mb-1">
              {isConnected
                ? 'Listening for incoming serial stream'
                : 'No USB Serial Port Connected'}
            </h3>
            <p className="font-sans text-xs text-slate-500 dark:text-slate-400 mb-4 leading-relaxed">
              {!webSerialSupported
                ? 'Web Serial API requires Chromium (Chrome / Edge) over HTTPS or localhost.'
                : isConnected
                  ? 'Port is open. Waiting for bytes from your USB CDC, FTDI, CH340, CP2102, or RS485 serial device.'
                  : serialBlockedByPolicy
                    ? 'Akses Web Serial USB diblokir di dalam iframe preview. Jalankan SerialRouter di localhost:3000 atau buka versi deploy standalone untuk menggunakan Web Serial API.'
                    : 'Select a USB CDC or RS485-to-USB serial port via Web Serial API to begin real-time streaming.'}
            </p>
            {!isConnected && (
              <div className="flex flex-wrap items-center justify-center gap-2 font-sans">
                <button
                  type="button"
                  onClick={onConnectUsb}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer"
                >
                  <Usb className="w-3.5 h-3.5" />
                  <span>Connect USB Serial Port</span>
                </button>

                {grantedPorts.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2">
                    {grantedPorts.map((gp) => (
                      <button
                        key={gp.index}
                        type="button"
                        onClick={() => onConnectGrantedPort(gp.port)}
                        className="px-2.5 py-1 rounded-md text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400 cursor-pointer"
                      >
                        Reconnect {gp.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          visibleFrames.map((frame, index) => (
            <div
              key={frame.id}
              className="px-3 py-1.5 flex items-start gap-3 hover:bg-indigo-50/40 dark:hover:bg-slate-800/40 transition-colors"
            >
              <span className="w-9 shrink-0 text-right text-[11px] text-slate-400 dark:text-slate-600 select-none tabular-nums">
                {index + 1}
              </span>
              <span className="shrink-0 text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                {formatTime(frame.timestamp)}
              </span>
              <span
                className={`shrink-0 text-[11px] font-semibold w-5 ${
                  frame.direction === 'TX'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-sky-600 dark:text-sky-400'
                }`}
              >
                {frame.direction}
              </span>

              <div className="flex-1 min-w-0 break-all">
                {effectiveMode === 'hex' && (
                  <div className="flex flex-col sm:flex-row sm:items-baseline gap-2">
                    <span className="text-slate-800 dark:text-slate-200">{frame.hex}</span>
                    <span className="text-slate-400 dark:text-slate-500 text-[11px]">
                      | {frame.text.replace(/[^\x20-\x7E]/g, '.')}
                    </span>
                  </div>
                )}

                {effectiveMode === 'ascii' && (
                  <span className="text-slate-800 dark:text-slate-100">
                    {frame.text || <span className="text-slate-400">{frame.hex}</span>}
                  </span>
                )}

                {effectiveMode === 'modbus' && (
                  <div className="flex flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-slate-800 dark:text-slate-200">{frame.hex}</span>
                      {frame.modbus && (
                        <span
                          className={`text-[11px] font-medium ${
                            frame.modbus.validCrc
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {frame.modbus.validCrc ? 'CRC OK' : 'CRC ERR'} · Slave #{frame.modbus.slaveId} ·{' '}
                          {frame.modbus.functionName}
                        </span>
                      )}
                    </div>
                    {frame.modbus?.registers && (
                      <div className="text-[11px] text-indigo-700 dark:text-indigo-300">
                        Regs: [{frame.modbus.registers.join(', ')}]
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* TX Command & Modbus RTU Poll Footer */}
      <div className="shrink-0 p-2.5 border-t border-slate-200/80 dark:border-slate-800 bg-[#F8FAFD] dark:bg-[#131C31] flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {(['ascii', 'hex', 'modbus'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setTxMode(m)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer uppercase transition-colors ${
                  txMode === m
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                TX {m}
              </button>
            ))}
          </div>
          {txMode === 'ascii' && (
            <select
              value={lineEnding}
              onChange={(e) => setLineEnding(e.target.value as '\\n' | '\\r\\n' | 'none')}
              className="text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 text-slate-700 dark:text-slate-300"
            >
              <option value="\n">Append LF (\n)</option>
              <option value="\r\n">Append CRLF (\r\n)</option>
              <option value="none">No Line Ending</option>
            </select>
          )}
          {txMode === 'modbus' && (
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Preview: {bytesToHex(buildModbusReadRequest(mbSlave, mbFc, mbAddr, mbCount))}
            </span>
          )}
        </div>

        {txMode === 'modbus' ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
              <span>Slave</span>
              <input
                type="number"
                min={1}
                max={247}
                value={mbSlave}
                onChange={(e) => setMbSlave(Number(e.target.value))}
                className="w-14 px-2 py-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </label>
            <select
              value={mbFc}
              onChange={(e) => setMbFc(Number(e.target.value) as 1 | 2 | 3 | 4 | 6)}
              className="px-2 py-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <option value={3}>FC 03 Holding</option>
              <option value={4}>FC 04 Input</option>
              <option value={1}>FC 01 Coils</option>
              <option value={6}>FC 06 Write Reg</option>
            </select>
            <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
              <span>Addr</span>
              <input
                type="number"
                min={0}
                max={65535}
                value={mbAddr}
                onChange={(e) => setMbAddr(Number(e.target.value))}
                className="w-16 px-2 py-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </label>
            <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
              <span>{mbFc === 6 ? 'Value' : 'Qty'}</span>
              <input
                type="number"
                min={1}
                max={125}
                value={mbCount}
                onChange={(e) => setMbCount(Number(e.target.value))}
                className="w-14 px-2 py-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </label>
            <button
              type="button"
              disabled={!isConnected}
              onClick={() => void handleSend()}
              title={isConnected ? 'Transmit Modbus RTU frame' : 'Connect USB Serial port first'}
              className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send RTU Poll</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={txInput}
              disabled={!isConnected}
              onChange={(e) => setTxInput(e.target.value)}
              placeholder={
                !isConnected
                  ? 'Connect USB Serial port to transmit...'
                  : txMode === 'hex'
                    ? 'e.g. 01 03 00 00 00 05 85 C9'
                    : 'Send ASCII command to serial device...'
              }
              className="flex-1 px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!isConnected}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
