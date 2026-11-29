import { BlockRule, ParsedRecord, SerialFrame } from '../types/serial';

export interface ParserHelpers {
  csv: (text: string, headers?: string[]) => Record<string, string | number | boolean | null>;
  kv: (text: string, pairSep?: string, kvSep?: string) => Record<string, string | number | boolean | null>;
  json: (text: string) => Record<string, unknown> | null;
  int16: (hi: number, lo: number) => number;
  uint16: (hi: number, lo: number) => number;
  float32: (b0: number, b1: number, b2: number, b3: number) => number;
}

function coercePrimitive(raw: string): string | number | boolean | null {
  const s = raw.trim();
  if (s === '') return null;
  if (s === 'true' || s === 'ON' || s === 'HIGH') return true;
  if (s === 'false' || s === 'OFF' || s === 'LOW') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

export const parserHelpers: ParserHelpers = {
  csv(text: string, headers?: string[]) {
    const parts = text.split(',').map((p) => p.trim());
    const out: Record<string, string | number | boolean | null> = {};
    parts.forEach((val, idx) => {
      const key = headers && headers[idx] ? headers[idx] : `col_${idx + 1}`;
      out[key] = coercePrimitive(val);
    });
    return out;
  },
  kv(text: string, pairSep = ',', kvSep = '=') {
    const out: Record<string, string | number | boolean | null> = {};
    const pairs = text.split(pairSep);
    for (const p of pairs) {
      const idx = p.indexOf(kvSep);
      if (idx > 0) {
        const key = p.slice(0, idx).trim();
        const val = p.slice(idx + kvSep.length);
        if (key) out[key] = coercePrimitive(val);
      }
    }
    return out;
  },
  json(text: string) {
    try {
      const trimmed = text.trim();
      if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
      return null;
    } catch {
      return null;
    }
  },
  uint16(hi: number, lo: number) {
    return ((hi & 0xff) << 8) | (lo & 0xff);
  },
  int16(hi: number, lo: number) {
    const u = ((hi & 0xff) << 8) | (lo & 0xff);
    return u > 0x7fff ? u - 0x10000 : u;
  },
  float32(b0: number, b1: number, b2: number, b3: number) {
    const buf = new ArrayBuffer(4);
    const view = new DataView(buf);
    view.setUint8(0, b0 & 0xff);
    view.setUint8(1, b1 & 0xff);
    view.setUint8(2, b2 & 0xff);
    view.setUint8(3, b3 & 0xff);
    return Number(view.getFloat32(0, false).toFixed(4));
  },
};

export type CompiledParserFn = (
  frame: SerialFrame,
  helpers: ParserHelpers
) => Record<string, unknown> | Array<Record<string, unknown>> | null;

function tryExtractStandaloneFunction(code: string): CompiledParserFn | null {
  const noSemi = code.replace(/;+\s*$/, '').trim();
  if (!noSemi) return null;

  const candidates: string[] = [noSemi];
  const varAssignMatch = noSemi.match(
    /^(?:export\s+)?(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*([\s\S]+)$/
  );
  if (varAssignMatch?.[1]) {
    candidates.push(varAssignMatch[1].trim());
  }

  for (const expr of candidates) {
    try {
      const evaluated = new Function(`"use strict"; return (${expr});`)();
      if (typeof evaluated === 'function') {
        return evaluated as CompiledParserFn;
      }
    } catch {
      // Not a single standalone function expression/declaration
    }
  }
  return null;
}

export function compileParserScript(script: string): {
  fn: CompiledParserFn | null;
  error: string | null;
} {
  let cleanScript = script.trim();
  const fenceMatch = cleanScript.match(/^```(?:javascript|js|ts)?\s*([\s\S]*?)```$/i);
  if (fenceMatch?.[1]) {
    cleanScript = fenceMatch[1].trim();
  }
  cleanScript = cleanScript.replace(/^export\s+default\s+/, '').trim();

  const standalone = tryExtractStandaloneFunction(cleanScript);
  if (standalone) {
    return { fn: standalone, error: null };
  }

  try {
    const fn = new Function('frame', 'helpers', `"use strict";\n${cleanScript}`) as CompiledParserFn;
    return { fn, error: null };
  } catch (err: unknown) {
    return {
      fn: null,
      error: err instanceof Error ? err.message : 'Syntax error in parser script.',
    };
  }
}

export function executeBlockPipeline(frame: SerialFrame, blocks: BlockRule[]): Array<Record<string, unknown>> {
  let rows: Array<Record<string, unknown>> = [{}];

  for (const block of blocks) {
    if (!block.enabled) continue;

    if (block.type === 'split_delimiter') {
      const sep = block.config.delimiter || ',';
      const names = (block.config.headers || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const parts = frame.text.split(sep).map((p) => p.trim());
      const obj: Record<string, unknown> = {};
      parts.forEach((val, idx) => {
        const key = names[idx] || `field_${idx + 1}`;
        obj[key] = coercePrimitive(val);
      });
      rows = rows.map((r) => ({ ...r, ...obj }));
    } else if (block.type === 'kv_parse') {
      const pairSep = block.config.pairSep || ',';
      const kvSep = block.config.kvSep || '=';
      const obj = parserHelpers.kv(frame.text, pairSep, kvSep);
      rows = rows.map((r) => ({ ...r, ...obj }));
    } else if (block.type === 'json_parse') {
      const parsed = parserHelpers.json(frame.text);
      if (parsed && !Array.isArray(parsed)) {
        rows = rows.map((r) => ({ ...r, ...parsed }));
      } else if (Array.isArray(parsed)) {
        rows = parsed.filter((x) => x && typeof x === 'object') as Array<Record<string, unknown>>;
      }
    } else if (block.type === 'regex_extract') {
      try {
        const pattern = new RegExp(block.config.pattern || '', block.config.flags || '');
        const match = pattern.exec(frame.text);
        if (match?.groups) {
          const obj: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(match.groups)) {
            obj[k] = coercePrimitive(v ?? '');
          }
          rows = rows.map((r) => ({ ...r, ...obj }));
        } else if (match && match.length > 1) {
          const obj: Record<string, unknown> = {};
          for (let i = 1; i < match.length; i++) {
            obj[`group_${i}`] = coercePrimitive(match[i] ?? '');
          }
          rows = rows.map((r) => ({ ...r, ...obj }));
        }
      } catch {
        // invalid regex ignored safely
      }
    } else if (block.type === 'modbus_map') {
      if (!frame.modbus || !frame.modbus.validCrc) return [];
      const regs = frame.modbus.signedRegisters || frame.modbus.registers || [];
      const mapSpec = (block.config.mapping || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const obj: Record<string, unknown> = {
        slaveId: frame.modbus.slaveId,
        fc: frame.modbus.functionCode,
      };
      if (mapSpec.length > 0) {
        mapSpec.forEach((entry, idx) => {
          const [name, scaleStr] = entry.split(':');
          const scale = scaleStr ? Number(scaleStr) : 1;
          if (idx < regs.length) {
            const rawVal = regs[idx];
            obj[name.trim()] = Number.isFinite(scale) ? Number((rawVal * scale).toFixed(3)) : rawVal;
          }
        });
      } else {
        regs.forEach((v, idx) => {
          obj[`reg_${idx}`] = v;
        });
      }
      rows = rows.map((r) => ({ ...r, ...obj }));
    } else if (block.type === 'scale_math') {
      const field = block.config.field?.trim();
      const mult = Number(block.config.multiplier ?? '1');
      const offset = Number(block.config.offset ?? '0');
      if (field && Number.isFinite(mult) && Number.isFinite(offset)) {
        rows = rows.map((r) => {
          const val = Number(r[field]);
          if (Number.isFinite(val)) {
            return { ...r, [field]: Number((val * mult + offset).toFixed(4)) };
          }
          return r;
        });
      }
    } else if (block.type === 'threshold_flag') {
      const field = block.config.field?.trim();
      const outputField = block.config.outputField?.trim() || 'alarm';
      const limit = Number(block.config.threshold ?? '0');
      const op = block.config.operator || '>';
      if (field && Number.isFinite(limit)) {
        rows = rows.map((r) => {
          const val = Number(r[field]);
          if (!Number.isFinite(val)) return r;
          const triggered =
            op === '>' ? val > limit : op === '<' ? val < limit : op === '>=' ? val >= limit : val <= limit;
          return { ...r, [outputField]: triggered };
        });
      }
    } else if (block.type === 'multi_target_split') {
      const lineSep = block.config.segmentSep || ';';
      const kvSep = block.config.kvSep || '=';
      const pairSep = block.config.pairSep || ',';
      const segments = frame.text
        .split(lineSep)
        .map((s) => s.trim())
        .filter(Boolean);
      if (segments.length > 0) {
        rows = segments.map((seg, idx) => {
          const colonIdx = seg.indexOf(':');
          if (colonIdx > 0) {
            const target = seg.slice(0, colonIdx).trim();
            const rest = seg.slice(colonIdx + 1);
            return { target, ...parserHelpers.kv(rest, pairSep, kvSep) };
          }
          return { target: `target_${idx + 1}`, ...parserHelpers.kv(seg, pairSep, kvSep) };
        });
      }
    }
  }

  return rows.filter((r) => Object.keys(r).length > 0);
}

export function normalizeParsedOutput(
  frame: SerialFrame,
  rawResult: Record<string, unknown> | Array<Record<string, unknown>> | null | undefined
): ParsedRecord[] {
  if (!rawResult) return [];
  const items = Array.isArray(rawResult) ? rawResult : [rawResult];
  const out: ParsedRecord[] = [];
  items.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const fields: Record<string, string | number | boolean | null> = {};
    let target: string | undefined;
    for (const [k, v] of Object.entries(item)) {
      if (k === 'target' && typeof v === 'string') {
        target = v;
      }
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v === null) {
        fields[k] = v;
      } else if (v !== undefined) {
        fields[k] = JSON.stringify(v);
      }
    }
    if (Object.keys(fields).length > 0) {
      out.push({
        id: `${frame.id}-${idx}`,
        frameId: frame.id,
        timestamp: frame.timestamp,
        target,
        fields,
      });
    }
  });
  return out;
}

export interface ParserPreset {
  id: string;
  name: string;
  description: string;
  protocolMode: 'raw' | 'hex' | 'modbus' | 'json';
  script: string;
  blocks: BlockRule[];
}

export const PARSER_PRESETS: ParserPreset[] = [
  {
    id: 'esp32_csv',
    name: 'ESP32 / Arduino CSV Telemetry',
    description: 'Parses comma-separated sensor frames: temp,humidity,pressure,rpm,fanOn',
    protocolMode: 'raw',
    script: `// Parse CSV line: temp,humidity,pressure,rpm,fanOn
const line = frame.text.trim();
if (!line || line.startsWith('#')) return null;

const data = helpers.csv(line, ['temp', 'humidity', 'pressure', 'rpm', 'fanOn']);
data.overTemp = Number(data.temp) > 36.0;
return data;`,
    blocks: [
      {
        id: 'b1',
        type: 'split_delimiter',
        enabled: true,
        label: 'Split CSV Columns',
        config: {
          delimiter: ',',
          headers: 'temp,humidity,pressure,rpm,fanOn',
        },
      },
      {
        id: 'b2',
        type: 'threshold_flag',
        enabled: true,
        label: 'Over-Temp Alert (> 36 C)',
        config: {
          field: 'temp',
          operator: '>',
          threshold: '36',
          outputField: 'overTemp',
        },
      },
    ],
  },
  {
    id: 'modbus_rtu',
    name: 'RS485 Modbus RTU Power Meter',
    description: 'Decodes CRC-16 verified Holding Registers (Voltage, Current, Power, Freq, Temp)',
    protocolMode: 'modbus',
    script: `// Decode Modbus RTU FC03/04 register payload
if (!frame.modbus || !frame.modbus.validCrc) return null;
const regs = frame.modbus.registers || [];
if (regs.length < 5) return null;

const voltage = Number((regs[0] * 0.1).toFixed(1));
const current = Number((regs[1] * 0.01).toFixed(2));
const powerW = regs[2];
const freqHz = Number((regs[3] * 0.01).toFixed(2));
const motorTemp = Number(((frame.modbus.signedRegisters?.[4] ?? regs[4]) * 0.1).toFixed(1));

return {
  slaveId: frame.modbus.slaveId,
  voltage,
  current,
  powerW,
  freqHz,
  motorTemp,
  overload: current > 12.5,
};`,
    blocks: [
      {
        id: 'm1',
        type: 'modbus_map',
        enabled: true,
        label: 'Map Holding Registers',
        config: {
          mapping: 'voltage:0.1,current:0.01,powerW:1,freqHz:0.01,motorTemp:0.1',
        },
      },
      {
        id: 'm2',
        type: 'threshold_flag',
        enabled: true,
        label: 'Overload Flag (> 12.5 A)',
        config: {
          field: 'current',
          operator: '>',
          threshold: '12.5',
          outputField: 'overload',
        },
      },
    ],
  },
  {
    id: 'high_speed_wave',
    name: 'High-Speed Oscilloscope Channels',
    description: 'Parses fast multi-channel waveform samples: ch1,ch2,ch3,trigger',
    protocolMode: 'raw',
    script: `// High-speed 4-channel oscilloscope frame
const line = frame.text.trim();
if (!line) return null;
return helpers.csv(line, ['ch1', 'ch2', 'ch3', 'trigger']);`,
    blocks: [
      {
        id: 'w1',
        type: 'split_delimiter',
        enabled: true,
        label: 'Split Waveform Channels',
        config: {
          delimiter: ',',
          headers: 'ch1,ch2,ch3,trigger',
        },
      },
    ],
  },
  {
    id: 'multi_target_line',
    name: '1-Line Multi-Target Split',
    description: 'Splits 1 serial line into multiple target records (e.g. ZONE_A:...;ZONE_B:...)',
    protocolMode: 'raw',
    script: `// Split 1 serial line into multiple target records
// Format: ZONE_A:temp=24.5,hum=58;ZONE_B:temp=31.2,hum=49
const segments = frame.text.trim().split(';').filter(Boolean);
return segments.map((seg) => {
  const [target, rest] = seg.split(':');
  return {
    target: (target || 'default').trim(),
    ...helpers.kv(rest || ''),
  };
});`,
    blocks: [
      {
        id: 'mt1',
        type: 'multi_target_split',
        enabled: true,
        label: 'Split Line by Target (;)',
        config: {
          segmentSep: ';',
          pairSep: ',',
          kvSep: '=',
        },
      },
    ],
  },
];
