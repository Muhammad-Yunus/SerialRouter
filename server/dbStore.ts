import fs from 'fs';
import path from 'path';

export interface StoredRecord {
  _id: string;
  _ingestedAt: number;
  _batchId?: string;
  _source?: string;
  [key: string]: unknown;
}

interface DbSnapshot {
  tables: Record<string, StoredRecord[]>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.resolve(DATA_DIR, 'serialrouter-db.json');
const MAX_ROWS_PER_TABLE = 5000;
const TABLE_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;

let snapshot: DbSnapshot = { tables: {} };
let writeQueue: Promise<void> = Promise.resolve();

function ensureInitialized() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DbSnapshot;
      if (parsed && typeof parsed === 'object' && parsed.tables && typeof parsed.tables === 'object') {
        snapshot = parsed;
      }
    } catch {
      snapshot = { tables: {} };
    }
  }
}

ensureInitialized();

function persistAsync() {
  const payload = JSON.stringify(snapshot);
  writeQueue = writeQueue
    .then(async () => {
      if (!fs.existsSync(DATA_DIR)) {
        await fs.promises.mkdir(DATA_DIR, { recursive: true });
      }
      const tmp = `${DB_FILE}.tmp`;
      await fs.promises.writeFile(tmp, payload, 'utf8');
      await fs.promises.rename(tmp, DB_FILE);
    })
    .catch((err) => {
      console.error('DB persist error:', err);
    });
}

export function validateTableName(table: unknown): string | null {
  if (typeof table !== 'string') return null;
  const trimmed = table.trim();
  if (!TABLE_NAME_RE.test(trimmed)) return null;
  return trimmed;
}

export function insertRecords(
  tableName: string,
  records: Record<string, unknown>[],
  meta?: { batchId?: string; source?: string }
): { inserted: number; totalInTable: number } {
  const validTable = validateTableName(tableName);
  if (!validTable) {
    throw new Error('Invalid table name. Use 1-64 alphanumeric, underscore, or hyphen characters.');
  }
  if (!snapshot.tables[validTable]) {
    snapshot.tables[validTable] = [];
  }
  const now = Date.now();
  const prepared: StoredRecord[] = records.map((rec, idx) => ({
    ...rec,
    _id: `${now}-${Math.random().toString(36).slice(2, 8)}-${idx}`,
    _ingestedAt: now,
    ...(meta?.batchId ? { _batchId: meta.batchId } : {}),
    ...(meta?.source ? { _source: meta.source } : {}),
  }));

  const target = snapshot.tables[validTable];
  target.push(...prepared);
  if (target.length > MAX_ROWS_PER_TABLE) {
    snapshot.tables[validTable] = target.slice(target.length - MAX_ROWS_PER_TABLE);
  }
  persistAsync();
  return {
    inserted: prepared.length,
    totalInTable: snapshot.tables[validTable].length,
  };
}

export function listTables(): Array<{ name: string; count: number; latestAt: number | null }> {
  return Object.entries(snapshot.tables).map(([name, rows]) => ({
    name,
    count: rows.length,
    latestAt: rows.length > 0 ? rows[rows.length - 1]._ingestedAt : null,
  }));
}

export function queryRecords(tableName: string, limit = 150): StoredRecord[] {
  const validTable = validateTableName(tableName);
  if (!validTable) return [];
  const rows = snapshot.tables[validTable] ?? [];
  const safeLimit = Math.max(1, Math.min(limit, 1000));
  return rows.slice(-safeLimit).reverse();
}

export function clearTable(tableName: string): boolean {
  const validTable = validateTableName(tableName);
  if (!validTable) return false;
  if (snapshot.tables[validTable]) {
    snapshot.tables[validTable] = [];
    persistAsync();
    return true;
  }
  return false;
}
