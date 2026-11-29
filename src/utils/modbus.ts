import { ModbusDecoded } from '../types/serial';

const FUNCTION_NAMES: Record<number, string> = {
  1: 'Read Coils (0x01)',
  2: 'Read Discrete Inputs (0x02)',
  3: 'Read Holding Registers (0x03)',
  4: 'Read Input Registers (0x04)',
  5: 'Write Single Coil (0x05)',
  6: 'Write Single Register (0x06)',
  15: 'Write Multiple Coils (0x0F)',
  16: 'Write Multiple Registers (0x10)',
};

/**
 * Standard Modbus RTU CRC-16 (polynomial 0xA001, little-endian wire order).
 */
export function computeModbusCrc16(bytes: Uint8Array, length = bytes.length): number {
  let crc = 0xffff;
  for (let pos = 0; pos < length; pos++) {
    crc ^= bytes[pos];
    for (let i = 0; i < 8; i++) {
      if ((crc & 0x0001) !== 0) {
        crc >>= 1;
        crc ^= 0xa001;
      } else {
        crc >>= 1;
      }
    }
  }
  return crc & 0xffff;
}

export function decodeModbusFrame(bytes: Uint8Array): ModbusDecoded | undefined {
  if (bytes.length < 4) return undefined;

  const slaveId = bytes[0];
  const fc = bytes[1];
  const payloadLen = bytes.length - 2;
  const crcComputed = computeModbusCrc16(bytes, payloadLen);
  const crcReceived = bytes[payloadLen] | (bytes[payloadLen + 1] << 8);
  const validCrc = crcComputed === crcReceived;

  if ((fc & 0x80) !== 0) {
    const baseFc = fc & 0x7f;
    return {
      validCrc,
      slaveId,
      functionCode: fc,
      functionName: `Exception (${FUNCTION_NAMES[baseFc] || `0x${baseFc.toString(16)}`})`,
      isException: true,
      exceptionCode: bytes[2],
      crcReceived,
      crcComputed,
    };
  }

  const functionName = FUNCTION_NAMES[fc] || `Function 0x${fc.toString(16).padStart(2, '0').toUpperCase()}`;

  // Response frames for FC 01/02 (Coils/Inputs)
  if ((fc === 1 || fc === 2) && bytes.length >= 5) {
    const byteCount = bytes[2];
    if (bytes.length === 3 + byteCount + 2) {
      const coils: boolean[] = [];
      for (let b = 0; b < byteCount; b++) {
        const val = bytes[3 + b];
        for (let bit = 0; bit < 8; bit++) {
          coils.push(((val >> bit) & 1) === 1);
        }
      }
      return {
        validCrc,
        slaveId,
        functionCode: fc,
        functionName,
        byteCount,
        coils,
        crcReceived,
        crcComputed,
      };
    }
  }

  // Response frames for FC 03/04 (Holding/Input Registers)
  if ((fc === 3 || fc === 4) && bytes.length >= 5) {
    const byteCount = bytes[2];
    if (bytes.length === 3 + byteCount + 2 && byteCount % 2 === 0) {
      const registers: number[] = [];
      const signedRegisters: number[] = [];
      for (let i = 0; i < byteCount; i += 2) {
        const u16 = (bytes[3 + i] << 8) | bytes[3 + i + 1];
        registers.push(u16);
        signedRegisters.push(u16 > 0x7fff ? u16 - 0x10000 : u16);
      }

      const float32Values: number[] = [];
      const view = new DataView(bytes.buffer, bytes.byteOffset + 3, byteCount);
      for (let i = 0; i + 3 < byteCount; i += 4) {
        float32Values.push(Number(view.getFloat32(i, false).toFixed(4)));
      }

      return {
        validCrc,
        slaveId,
        functionCode: fc,
        functionName,
        byteCount,
        registers,
        signedRegisters,
        float32Values,
        crcReceived,
        crcComputed,
      };
    }
  }

  // Single register/coil write or standard 8-byte request frame
  if ((fc === 5 || fc === 6 || fc === 3 || fc === 4) && bytes.length === 8) {
    const regAddr = (bytes[2] << 8) | bytes[3];
    const value = (bytes[4] << 8) | bytes[5];
    return {
      validCrc,
      slaveId,
      functionCode: fc,
      functionName,
      registers: [regAddr, value],
      signedRegisters: [regAddr, value > 0x7fff ? value - 0x10000 : value],
      crcReceived,
      crcComputed,
    };
  }

  return {
    validCrc,
    slaveId,
    functionCode: fc,
    functionName,
    crcReceived,
    crcComputed,
  };
}

export function buildModbusReadRequest(
  slaveId: number,
  functionCode: 1 | 2 | 3 | 4 | 6,
  address: number,
  countOrValue: number
): Uint8Array {
  const frame = new Uint8Array(8);
  frame[0] = slaveId & 0xff;
  frame[1] = functionCode & 0xff;
  frame[2] = (address >> 8) & 0xff;
  frame[3] = address & 0xff;
  frame[4] = (countOrValue >> 8) & 0xff;
  frame[5] = countOrValue & 0xff;
  const crc = computeModbusCrc16(frame, 6);
  frame[6] = crc & 0xff; // Lo
  frame[7] = (crc >> 8) & 0xff; // Hi
  return frame;
}

export function bytesToHex(bytes: Uint8Array): string {
  const parts: string[] = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    parts[i] = bytes[i].toString(16).padStart(2, '0').toUpperCase();
  }
  return parts.join(' ');
}

export function hexStringToBytes(hex: string): Uint8Array {
  const cleaned = hex.replace(/[^0-9a-fA-F]/g, '');
  const len = Math.floor(cleaned.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
