import { useCallback, useEffect, useMemo, useState } from 'react';
import { Database, Download, Globe, RefreshCw, Search, Trash2 } from 'lucide-react';

interface TableInfo {
  name: string;
  count: number;
  latestAt: number | null;
}

interface EchoEntry {
  id: string;
  receivedAt: number;
  method: string;
  body: unknown;
}

export function DatabaseInspectorView() {
  const [mode, setMode] = useState<'db' | 'echo'>('db');
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [selectedTable, setSelectedTable] = useState<string>('');
  const [records, setRecords] = useState<Array<Record<string, unknown>>>([]);
  const [echoEntries, setEchoEntries] = useState<EchoEntry[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, eRes] = await Promise.all([
        fetch('/api/ingest/db/tables'),
        fetch('/api/ingest/echo'),
      ]);
      const tJson = (await tRes.json()) as { tables?: TableInfo[] };
      const eJson = (await eRes.json()) as { entries?: EchoEntry[] };
      const nextTables = tJson.tables || [];
      setTables(nextTables);
      setEchoEntries(eJson.entries || []);

      const activeTable =
        selectedTable && nextTables.some((t) => t.name === selectedTable)
          ? selectedTable
          : nextTables[0]?.name || '';
      setSelectedTable(activeTable);

      if (activeTable) {
        const rRes = await fetch(`/api/ingest/db/records?table=${encodeURIComponent(activeTable)}&limit=250`);
        const rJson = (await rRes.json()) as { records?: Array<Record<string, unknown>> };
        setRecords(rJson.records || []);
      } else {
        setRecords([]);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedTable]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelectTable = async (name: string) => {
    setSelectedTable(name);
    const rRes = await fetch(`/api/ingest/db/records?table=${encodeURIComponent(name)}&limit=250`);
    const rJson = (await rRes.json()) as { records?: Array<Record<string, unknown>> };
    setRecords(rJson.records || []);
  };

  const handleClear = async () => {
    if (mode === 'db' && selectedTable) {
      await fetch(`/api/ingest/db/records?table=${encodeURIComponent(selectedTable)}`, {
        method: 'DELETE',
      });
    } else if (mode === 'echo') {
      await fetch('/api/ingest/echo', { method: 'DELETE' });
    }
    void loadData();
  };

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
  }, [records, searchQuery]);

  const filteredEcho = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return echoEntries;
    return echoEntries.filter((e) => JSON.stringify(e).toLowerCase().includes(q));
  }, [echoEntries, searchQuery]);

  const columns = useMemo(
    () =>
      Array.from(
        new Set(filteredRecords.slice(0, 40).flatMap((r) => Object.keys(r).filter((k) => k !== '_id')))
      ),
    [filteredRecords]
  );

  const handleExportJson = () => {
    const data = mode === 'db' ? filteredRecords : filteredEcho;
    if (data.length === 0) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = mode === 'db' ? `${selectedTable || 'db'}.json` : 'http-echo-logs.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    if (mode !== 'db' || filteredRecords.length === 0) return;
    const header = columns.join(',');
    const lines = filteredRecords.map((rec) =>
      columns
        .map((c) => {
          const val = rec[c];
          if (val === undefined || val === null) return '';
          const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
          return str.includes(',') ? `"${str.replace(/"/g, '""')}"` : str;
        })
        .join(',')
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedTable || 'db'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col p-5 gap-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setMode('db')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                mode === 'db'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Database className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Persisted DB Tables</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('echo')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                mode === 'echo'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Globe className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>HTTP Webhook Echo Sink ({echoEntries.length})</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter records..."
              className="pl-8 pr-3 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 w-44"
            />
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {mode === 'db' && (
            <button
              type="button"
              disabled={filteredRecords.length === 0}
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          )}

          <button
            type="button"
            disabled={(mode === 'db' ? filteredRecords.length : filteredEcho.length) === 0}
            onClick={handleExportJson}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON</span>
          </button>

          <button
            type="button"
            disabled={mode === 'db' ? !selectedTable || records.length === 0 : echoEntries.length === 0}
            onClick={() => void handleClear()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {mode === 'db' ? (
        <div className="flex-1 min-h-0 flex gap-4 overflow-hidden">
          <aside className="w-56 shrink-0 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-3 overflow-y-auto space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 pb-1">
              Tables
            </div>
            {tables.length === 0 ? (
              <div className="text-xs text-slate-400 py-4">
                No tables yet. Run the Direct DB node in Integration Flow.
              </div>
            ) : (
              tables.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => void handleSelectTable(t.name)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-mono cursor-pointer transition-colors ${
                    selectedTable === t.name
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span className="truncate">{t.name}</span>
                  <span className="text-slate-400 tabular-nums">{t.count}</span>
                </button>
              ))
            )}
          </aside>

          <div className="flex-1 min-w-0 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-auto">
            {filteredRecords.length === 0 ? (
              <div className="h-full flex items-center justify-center p-6 text-xs text-slate-400">
                Select a populated table or run the Integration Flow to persist batches from live serial data.
              </div>
            ) : (
              <table className="w-full text-left text-xs font-mono tabular-nums border-collapse">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    {columns.map((c) => (
                      <th key={c} className="px-3 py-2.5 font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {filteredRecords.map((rec, idx) => (
                    <tr key={String(rec._id || idx)} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      {columns.map((c) => {
                        const val = rec[c];
                        const formatted =
                          c === '_ingestedAt' && typeof val === 'number'
                            ? new Date(val).toLocaleTimeString()
                            : val === undefined || val === null
                              ? '—'
                              : typeof val === 'object'
                                ? JSON.stringify(val)
                                : String(val);
                        return (
                          <td key={c} className="px-3 py-2 text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {formatted}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {filteredEcho.length === 0 ? (
            <div className="h-full flex items-center justify-center p-6 text-xs text-slate-400">
              No HTTP webhook deliveries recorded yet.
            </div>
          ) : (
            filteredEcho.map((entry) => (
              <div key={entry.id} className="p-3.5 space-y-1.5 font-mono text-xs">
                <div className="flex items-center gap-3 text-slate-500 dark:text-slate-400 tabular-nums">
                  <span className="font-semibold text-cyan-600 dark:text-cyan-400">{entry.method}</span>
                  <span>{new Date(entry.receivedAt).toLocaleTimeString()}</span>
                  <span>ID {entry.id}</span>
                </div>
                <pre className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 overflow-x-auto text-[11px]">
                  {JSON.stringify(entry.body, null, 2)}
                </pre>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
