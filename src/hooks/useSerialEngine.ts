import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BlockRule,
  ParsedRecord,
  ProtocolMode,
  SerialConfig,
  SerialFrame,
} from '../types/serial';
import { AUTO_DETECT_CANDIDATES, BaudScoreResult, scoreSerialSample } from '../utils/baudDetector';
import { bytesToHex, decodeModbusFrame } from '../utils/modbus';
import {
  compileParserScript,
  executeBlockPipeline,
  normalizeParsedOutput,
  parserHelpers,
} from '../utils/parserEngine';

export interface SerialPortLike {
  open(options: {
    baudRate: number;
    dataBits?: 7 | 8;
    stopBits?: 1 | 2;
    parity?: 'none' | 'even' | 'odd';
  }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
}

interface NavigatorSerialLike {
  requestPort(options?: unknown): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
}

export interface GrantedPortInfo {
  index: number;
  label: string;
  port: SerialPortLike;
}

const MAX_FRAMES = 4000;
const MAX_PARSED = 2000;
const UI_FLUSH_INTERVAL_MS = 45;

export interface UseSerialEngineOptions {
  parserMode: 'script' | 'blocks';
  parserScript: string;
  parserBlocks: BlockRule[];
  onParsedBatch?: (records: ParsedRecord[]) => void;
}

function formatPortLabel(port: SerialPortLike, index?: number): string {
  const info = port.getInfo?.();
  if (info?.usbVendorId !== undefined || info?.usbProductId !== undefined) {
    const vid = info.usbVendorId !== undefined ? `0x${info.usbVendorId.toString(16).padStart(4, '0')}` : 'CDC';
    const pid = info.usbProductId !== undefined ? `0x${info.usbProductId.toString(16).padStart(4, '0')}` : 'USB';
    return `USB Serial (${vid}:${pid})`;
  }
  return index !== undefined ? `USB Serial #${index + 1}` : 'USB Serial CDC';
}

export function useSerialEngine(options: UseSerialEngineOptions) {
  const [config, setConfig] = useState<SerialConfig>({
    baudRate: 115200,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    delimiter: '\n',
    protocolMode: 'raw',
  });

  const [isConnected, setIsConnected] = useState(false);
  const [portLabel, setPortLabel] = useState<string>('');
  const [grantedPorts, setGrantedPorts] = useState<GrantedPortInfo[]>([]);
  const [isPaused, setIsPaused] = useState(false);

  const [frames, setFrames] = useState<SerialFrame[]>([]);
  const [parsedRecords, setParsedRecords] = useState<ParsedRecord[]>([]);
  const [parserError, setParserError] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [serialBlockedByPolicy, setSerialBlockedByPolicy] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    const doc = document as unknown as {
      permissionsPolicy?: { allowsFeature?: (name: string) => boolean };
      featurePolicy?: { allowsFeature?: (name: string) => boolean };
    };
    const policy = doc.permissionsPolicy || doc.featurePolicy;
    if (policy && typeof policy.allowsFeature === 'function') {
      try {
        return !policy.allowsFeature('serial');
      } catch {
        return false;
      }
    }
    return false;
  });

  const [autoDetectState, setAutoDetectState] = useState<{
    running: boolean;
    currentBaud: number | null;
    results: BaudScoreResult[];
    winner: BaudScoreResult | null;
  }>({
    running: false,
    currentBaud: null,
    results: [],
    winner: null,
  });

  const [stats, setStats] = useState({
    rxBytesPerSec: 0,
    framesPerSec: 0,
    totalFrames: 0,
    totalBytes: 0,
  });

  const framesBufRef = useRef<SerialFrame[]>([]);
  const parsedBufRef = useRef<ParsedRecord[]>([]);
  const pendingParsedForPipelineRef = useRef<ParsedRecord[]>([]);
  const dirtyRef = useRef(false);
  const frameIdCounterRef = useRef(1);
  const pausedRef = useRef(false);
  pausedRef.current = isPaused;

  const configRef = useRef(config);
  configRef.current = config;

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const compiledFnRef = useRef(compileParserScript(options.parserScript));
  useEffect(() => {
    const compiled = compileParserScript(options.parserScript);
    compiledFnRef.current = compiled;
    setParserError(compiled.error);
  }, [options.parserScript]);

  const secBytesRef = useRef(0);
  const secFramesRef = useRef(0);
  const totalBytesRef = useRef(0);

  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const readingActiveRef = useRef(false);
  const byteAccumulatorRef = useRef<number[]>([]);
  const frameTimeoutRef = useRef<number | null>(null);
  const textDecoderRef = useRef(new TextDecoder('utf-8', { fatal: false }));

  const webSerialSupported =
    typeof navigator !== 'undefined' &&
    'serial' in navigator &&
    Boolean((navigator as unknown as { serial?: NavigatorSerialLike }).serial);

  const refreshGrantedPorts = useCallback(async () => {
    if (!webSerialSupported) return;
    try {
      const serial = (navigator as unknown as { serial: NavigatorSerialLike }).serial;
      const ports = await serial.getPorts();
      setGrantedPorts(
        ports.map((p, idx) => ({
          index: idx,
          label: formatPortLabel(p, idx),
          port: p,
        }))
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('permissions policy')) {
        setSerialBlockedByPolicy(true);
      }
    }
  }, [webSerialSupported]);

  useEffect(() => {
    void refreshGrantedPorts();
  }, [refreshGrantedPorts]);

  const parseAndStoreFrame = useCallback((frame: SerialFrame) => {
    framesBufRef.current.push(frame);
    if (framesBufRef.current.length > MAX_FRAMES) {
      framesBufRef.current.splice(0, framesBufRef.current.length - MAX_FRAMES);
    }

    if (frame.direction === 'RX') {
      const opts = optionsRef.current;
      try {
        let rawOut: Record<string, unknown> | Array<Record<string, unknown>> | null = null;
        if (opts.parserMode === 'script') {
          if (compiledFnRef.current.fn) {
            rawOut = compiledFnRef.current.fn(frame, parserHelpers);
          }
        } else {
          rawOut = executeBlockPipeline(frame, opts.parserBlocks);
        }
        const records = normalizeParsedOutput(frame, rawOut);
        if (records.length > 0) {
          parsedBufRef.current.push(...records);
          if (parsedBufRef.current.length > MAX_PARSED) {
            parsedBufRef.current.splice(0, parsedBufRef.current.length - MAX_PARSED);
          }
          pendingParsedForPipelineRef.current.push(...records);
        }
        if (opts.parserMode === 'blocks' || !compiledFnRef.current.error) {
          setParserError(null);
        }
      } catch (err) {
        setParserError(err instanceof Error ? err.message : 'Runtime parser error');
      }
    }

    dirtyRef.current = true;
  }, []);

  const commitPacketBytes = useCallback(
    (bytes: Uint8Array, direction: 'RX' | 'TX' = 'RX') => {
      if (bytes.length === 0) return;
      if (pausedRef.current && direction === 'RX') return;

      const now = Date.now();
      secBytesRef.current += bytes.length;
      secFramesRef.current += 1;
      totalBytesRef.current += bytes.length;

      const mode = configRef.current.protocolMode;
      const hex = bytesToHex(bytes);
      const text = textDecoderRef.current.decode(bytes).replace(/[\r\n]+$/, '');
      const modbus =
        mode === 'modbus' || (bytes.length >= 4 && bytes.length <= 256)
          ? decodeModbusFrame(bytes)
          : undefined;

      const frame: SerialFrame = {
        id: frameIdCounterRef.current++,
        timestamp: now,
        direction,
        rawBytes: bytes,
        hex,
        text,
        modbus: modbus && (mode === 'modbus' || modbus.validCrc) ? modbus : undefined,
      };

      parseAndStoreFrame(frame);
    },
    [parseAndStoreFrame]
  );

  const ingestRawChunk = useCallback(
    (chunk: Uint8Array) => {
      if (pausedRef.current) return;
      const { delimiter, protocolMode } = configRef.current;

      if (protocolMode === 'modbus' || protocolMode === 'hex' || !delimiter) {
        for (let i = 0; i < chunk.length; i++) {
          byteAccumulatorRef.current.push(chunk[i]);
        }
        if (frameTimeoutRef.current !== null) {
          window.clearTimeout(frameTimeoutRef.current);
        }
        frameTimeoutRef.current = window.setTimeout(() => {
          if (byteAccumulatorRef.current.length > 0) {
            const packet = new Uint8Array(byteAccumulatorRef.current);
            byteAccumulatorRef.current = [];
            commitPacketBytes(packet, 'RX');
          }
        }, 18);
        return;
      }

      const delimBytes = new TextEncoder().encode(delimiter);
      const lastDelimByte = delimBytes[delimBytes.length - 1];

      for (let i = 0; i < chunk.length; i++) {
        const b = chunk[i];
        byteAccumulatorRef.current.push(b);

        if (b === lastDelimByte && byteAccumulatorRef.current.length >= delimBytes.length) {
          let matched = true;
          const base = byteAccumulatorRef.current.length - delimBytes.length;
          for (let d = 0; d < delimBytes.length; d++) {
            if (byteAccumulatorRef.current[base + d] !== delimBytes[d]) {
              matched = false;
              break;
            }
          }
          if (matched) {
            const packet = new Uint8Array(byteAccumulatorRef.current);
            byteAccumulatorRef.current = [];
            commitPacketBytes(packet, 'RX');
          }
        } else if (byteAccumulatorRef.current.length >= 4096) {
          const packet = new Uint8Array(byteAccumulatorRef.current);
          byteAccumulatorRef.current = [];
          commitPacketBytes(packet, 'RX');
        }
      }
    },
    [commitPacketBytes]
  );

  useEffect(() => {
    const flushTimer = window.setInterval(() => {
      if (dirtyRef.current) {
        dirtyRef.current = false;
        setFrames([...framesBufRef.current]);
        setParsedRecords([...parsedBufRef.current]);

        if (pendingParsedForPipelineRef.current.length > 0) {
          const batch = pendingParsedForPipelineRef.current.splice(0);
          optionsRef.current.onParsedBatch?.(batch);
        }
      }
    }, UI_FLUSH_INTERVAL_MS);

    const statsTimer = window.setInterval(() => {
      setStats({
        rxBytesPerSec: secBytesRef.current,
        framesPerSec: secFramesRef.current,
        totalFrames: frameIdCounterRef.current - 1,
        totalBytes: totalBytesRef.current,
      });
      secBytesRef.current = 0;
      secFramesRef.current = 0;
    }, 1000);

    return () => {
      window.clearInterval(flushTimer);
      window.clearInterval(statsTimer);
    };
  }, []);

  const readLoop = useCallback(
    async (port: SerialPortLike) => {
      readingActiveRef.current = true;
      while (port.readable && readingActiveRef.current) {
        const reader = port.readable.getReader();
        readerRef.current = reader;
        try {
          while (readingActiveRef.current) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value && value.length > 0) {
              ingestRawChunk(value);
            }
          }
        } catch (err) {
          if (readingActiveRef.current) {
            setConnectionError(err instanceof Error ? err.message : 'Serial read error');
            setIsConnected(false);
            setPortLabel('');
            portRef.current = null;
          }
          break;
        } finally {
          reader.releaseLock();
          readerRef.current = null;
        }
      }
    },
    [ingestRawChunk]
  );

  const openPortInstance = useCallback(
    async (port: SerialPortLike) => {
      await port.open({
        baudRate: configRef.current.baudRate,
        dataBits: configRef.current.dataBits,
        stopBits: configRef.current.stopBits,
        parity: configRef.current.parity,
      });
      portRef.current = port;
      setIsConnected(true);
      setPortLabel(formatPortLabel(port));
      void refreshGrantedPorts();
      void readLoop(port);
    },
    [readLoop, refreshGrantedPorts]
  );

  const connectUsbPort = useCallback(async () => {
    setConnectionError(null);
    if (!webSerialSupported) {
      setConnectionError(
        'Web Serial API is not supported in this browser/context. Open in Chrome or Edge over HTTPS to read USB Serial / RS485 ports.'
      );
      return;
    }

    try {
      const serial = (navigator as unknown as { serial: NavigatorSerialLike }).serial;
      const port = await serial.requestPort();
      await openPortInstance(port);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to open USB Serial port.';
      if (msg.toLowerCase().includes('permissions policy')) {
        setSerialBlockedByPolicy(true);
        setConnectionError(
          'Browser memblokir Web Serial di dalam iframe preview (Permissions Policy). Buka SerialRouter di tab browser baru agar popup izin USB Serial muncul.'
        );
      } else if (!msg.toLowerCase().includes('no port selected')) {
        setConnectionError(msg);
      }
    }
  }, [openPortInstance, webSerialSupported]);

  const connectGrantedPort = useCallback(
    async (port: SerialPortLike) => {
      setConnectionError(null);
      try {
        await openPortInstance(port);
      } catch (err) {
        setConnectionError(err instanceof Error ? err.message : 'Failed to open authorized port.');
      }
    },
    [openPortInstance]
  );

  const disconnectPort = useCallback(async () => {
    readingActiveRef.current = false;
    if (frameTimeoutRef.current !== null) {
      window.clearTimeout(frameTimeoutRef.current);
      frameTimeoutRef.current = null;
    }
    if (readerRef.current) {
      try {
        await readerRef.current.cancel();
      } catch {
        // ignore cancel error
      }
    }
    if (portRef.current) {
      try {
        await portRef.current.close();
      } catch {
        // ignore close error
      }
      portRef.current = null;
    }
    setIsConnected(false);
    setPortLabel('');
  }, []);

  const updateConfig = useCallback(
    async (patch: Partial<SerialConfig>) => {
      const next = { ...configRef.current, ...patch };
      setConfig(next);

      const framingChanged =
        (patch.baudRate !== undefined && patch.baudRate !== configRef.current.baudRate) ||
        (patch.dataBits !== undefined && patch.dataBits !== configRef.current.dataBits) ||
        (patch.stopBits !== undefined && patch.stopBits !== configRef.current.stopBits) ||
        (patch.parity !== undefined && patch.parity !== configRef.current.parity);

      if (framingChanged && portRef.current) {
        const port = portRef.current;
        readingActiveRef.current = false;
        if (readerRef.current) {
          try {
            await readerRef.current.cancel();
          } catch {
            // ignore
          }
        }
        try {
          await port.close();
          await port.open({
            baudRate: next.baudRate,
            dataBits: next.dataBits,
            stopBits: next.stopBits,
            parity: next.parity,
          });
          void readLoop(port);
        } catch (err) {
          setConnectionError(err instanceof Error ? err.message : 'Failed to apply serial port framing.');
        }
      }
    },
    [readLoop]
  );

  // Real hardware Auto-Detect Baudrate (only runs on an active connected USB SerialPort)
  const runAutoDetectBaud = useCallback(async () => {
    setConnectionError(null);
    const port = portRef.current;
    if (!port) {
      setConnectionError('Connect a real USB Serial port first to run hardware baudrate detection.');
      return;
    }

    const results: BaudScoreResult[] = [];
    setAutoDetectState({ running: true, currentBaud: null, results: [], winner: null });

    readingActiveRef.current = false;
    if (readerRef.current) {
      try {
        await readerRef.current.cancel();
      } catch {
        // ignore
      }
    }
    try {
      await port.close();
    } catch {
      // ignore
    }

    for (const candidate of AUTO_DETECT_CANDIDATES) {
      setAutoDetectState((prev) => ({ ...prev, currentBaud: candidate }));
      try {
        await port.open({
          baudRate: candidate,
          dataBits: configRef.current.dataBits,
          stopBits: configRef.current.stopBits,
          parity: configRef.current.parity,
        });

        const chunks: number[] = [];
        if (port.readable) {
          const reader = port.readable.getReader();
          const deadline = Date.now() + 220;
          try {
            while (Date.now() < deadline && chunks.length < 256) {
              const readPromise = reader.read();
              const timeoutPromise = new Promise<{ done: true; value: undefined }>((resolve) =>
                setTimeout(() => resolve({ done: true, value: undefined }), Math.max(25, deadline - Date.now()))
              );
              const res = await Promise.race([readPromise, timeoutPromise]);
              if (res.done || !res.value) break;
              for (let i = 0; i < res.value.length; i++) chunks.push(res.value[i]);
            }
          } finally {
            try {
              await reader.cancel();
            } catch {
              // ignore
            }
            reader.releaseLock();
          }
        }
        await port.close();

        const scored = scoreSerialSample(new Uint8Array(chunks), candidate);
        results.push(scored);
        setAutoDetectState((prev) => ({ ...prev, results: [...results] }));

        if (scored.score >= 92) break;
      } catch {
        results.push({
          baudRate: candidate,
          score: 0,
          protocolHint: 'noise',
          samplePreview: 'Unable to open at this baud',
        });
      }
    }

    const best = [...results].sort((a, b) => b.score - a.score)[0] || null;
    const targetBaud = best && best.score > 20 ? best.baudRate : configRef.current.baudRate;
    const nextMode: ProtocolMode =
      best?.protocolHint === 'modbus'
        ? 'modbus'
        : best?.protocolHint === 'json'
          ? 'json'
          : configRef.current.protocolMode;

    try {
      await port.open({
        baudRate: targetBaud,
        dataBits: configRef.current.dataBits,
        stopBits: configRef.current.stopBits,
        parity: configRef.current.parity,
      });
      setConfig((prev) => ({ ...prev, baudRate: targetBaud, protocolMode: nextMode }));
      void readLoop(port);
      setAutoDetectState({ running: false, currentBaud: null, results, winner: best });
    } catch (err) {
      setConnectionError(err instanceof Error ? err.message : 'Failed to re-open port after baud scan.');
      setAutoDetectState({ running: false, currentBaud: null, results, winner: best });
    }
  }, [readLoop]);

  const sendTxBytes = useCallback(
    async (bytes: Uint8Array) => {
      if (!portRef.current?.writable) {
        setConnectionError('Cannot transmit: USB Serial port is not connected.');
        return;
      }
      const writer = portRef.current.writable.getWriter();
      try {
        await writer.write(bytes);
        commitPacketBytes(bytes, 'TX');
      } catch (err) {
        setConnectionError(err instanceof Error ? err.message : 'Serial write error.');
      } finally {
        writer.releaseLock();
      }
    },
    [commitPacketBytes]
  );

  const reparseExistingFrames = useCallback(
    (override?: {
      parserMode?: 'script' | 'blocks';
      parserScript?: string;
      parserBlocks?: BlockRule[];
    }) => {
      const opts = optionsRef.current;
      const mode = override?.parserMode ?? opts.parserMode;
      const script = override?.parserScript ?? opts.parserScript;
      const blocks = override?.parserBlocks ?? opts.parserBlocks;

      const compiled = compileParserScript(script);
      compiledFnRef.current = compiled;
      setParserError(mode === 'script' ? compiled.error : null);

      const nextParsed: ParsedRecord[] = [];
      for (const frame of framesBufRef.current) {
        if (frame.direction !== 'RX') continue;
        try {
          const rawOut =
            mode === 'script'
              ? compiled.fn
                ? compiled.fn(frame, parserHelpers)
                : null
              : executeBlockPipeline(frame, blocks);
          const recs = normalizeParsedOutput(frame, rawOut);
          nextParsed.push(...recs);
        } catch (err) {
          setParserError(err instanceof Error ? err.message : 'Parser error');
          break;
        }
      }
      parsedBufRef.current = nextParsed.slice(-MAX_PARSED);
      setParsedRecords([...parsedBufRef.current]);
    },
    []
  );

  const clearBuffers = useCallback(() => {
    framesBufRef.current = [];
    parsedBufRef.current = [];
    pendingParsedForPipelineRef.current = [];
    frameIdCounterRef.current = 1;
    totalBytesRef.current = 0;
    setFrames([]);
    setParsedRecords([]);
  }, []);

  return {
    config,
    updateConfig,
    isConnected,
    portLabel,
    webSerialSupported,
    serialBlockedByPolicy,
    grantedPorts,
    isPaused,
    setIsPaused,
    frames,
    parsedRecords,
    parserError,
    connectionError,
    stats,
    autoDetectState,
    connectUsbPort,
    connectGrantedPort,
    disconnectPort,
    runAutoDetectBaud,
    sendTxBytes,
    reparseExistingFrames,
    clearBuffers,
  };
}
