import { decodeModbusFrame } from './modbus';

export const STANDARD_BAUD_RATES = [
  1200,
  2400,
  4800,
  9600,
  19200,
  38400,
  57600,
  115200,
  230400,
  460800,
  921600,
  1000000,
  2000000,
] as const;

export const AUTO_DETECT_CANDIDATES = [
  115200,
  9600,
  57600,
  38400,
  19200,
  230400,
  460800,
  921600,
  4800,
  1200,
];

export interface BaudScoreResult {
  baudRate: number;
  score: number;
  protocolHint: 'modbus' | 'json' | 'ascii' | 'noise';
  samplePreview: string;
}

/**
 * Scores a captured byte buffer to determine whether the baud rate produced valid framing.
 * Prioritizes valid Modbus RTU CRC-16 frames, structured JSON/NMEA, and printable ASCII ratio.
 */
export function scoreSerialSample(bytes: Uint8Array, baudRate: number): BaudScoreResult {
  if (bytes.length === 0) {
    return { baudRate, score: 0, protocolHint: 'noise', samplePreview: '' };
  }

  // Check Modbus RTU CRC-16 match on candidate slices
  if (bytes.length >= 5 && bytes.length <= 256) {
    const modbus = decodeModbusFrame(bytes);
    if (modbus && modbus.validCrc && modbus.slaveId >= 1 && modbus.slaveId <= 247) {
      return {
        baudRate,
        score: 98,
        protocolHint: 'modbus',
        samplePreview: `Modbus Slave #${modbus.slaveId} ${modbus.functionName}`,
      };
    }
  }

  // Also scan sub-frames inside larger chunk for Modbus RTU CRC
  if (bytes.length > 7) {
    for (let offset = 0; offset <= Math.min(bytes.length - 7, 32); offset++) {
      const fc = bytes[offset + 1];
      if (fc === 3 || fc === 4 || fc === 1 || fc === 2) {
        const byteCount = bytes[offset + 2];
        const totalLen = 3 + byteCount + 2;
        if (byteCount > 0 && byteCount <= 64 && offset + totalLen <= bytes.length) {
          const slice = bytes.subarray(offset, offset + totalLen);
          const m = decodeModbusFrame(slice);
          if (m?.validCrc) {
            return {
              baudRate,
              score: 96,
              protocolHint: 'modbus',
              samplePreview: `Modbus Slave #${m.slaveId} CRC OK`,
            };
          }
        }
      }
    }
  }

  let printable = 0;
  let delimiters = 0;
  let highBitNoise = 0;
  let nulls = 0;

  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0) nulls++;
    else if (b === 10 || b === 13 || b === 9) {
      printable++;
      delimiters++;
    } else if (b >= 32 && b <= 126) {
      printable++;
    } else if (b >= 128) {
      highBitNoise++;
    }
  }

  const ratio = printable / bytes.length;
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const text = decoder.decode(bytes).replace(/\uFFFD/g, '?');
  const trimmed = text.trim();

  let score = Math.round(ratio * 70);
  if (delimiters > 0) score += Math.min(15, delimiters * 5);
  if (nulls > bytes.length * 0.1) score -= 35;
  if (highBitNoise > bytes.length * 0.25) score -= 40;

  let protocolHint: BaudScoreResult['protocolHint'] = ratio > 0.8 ? 'ascii' : 'noise';

  if (trimmed.includes('{') && trimmed.includes('}') && trimmed.includes(':')) {
    score += 15;
    protocolHint = 'json';
  } else if (trimmed.includes(',') || trimmed.includes('=')) {
    score += 10;
  }

  return {
    baudRate,
    score: Math.max(0, Math.min(100, score)),
    protocolHint,
    samplePreview: trimmed.slice(0, 64).replace(/\s+/g, ' '),
  };
}
