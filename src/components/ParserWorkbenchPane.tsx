import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Blocks,
  Bot,
  Code2,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { BlockRule, BlockType, ParsedRecord } from '../types/serial';
import { PARSER_PRESETS } from '../utils/parserEngine';

interface ParserWorkbenchPaneProps {
  parserMode: 'script' | 'blocks';
  onChangeParserMode: (mode: 'script' | 'blocks') => void;
  parserScript: string;
  onChangeParserScript: (script: string) => void;
  parserBlocks: BlockRule[];
  onChangeParserBlocks: (blocks: BlockRule[]) => void;
  parserError: string | null;
  parsedRecords: ParsedRecord[];
  onReparse: () => void;
  onApplyPreset: (presetId: string) => void;
  onAskAiParser: () => void;
}

const BLOCK_CATALOG: Array<{ type: BlockType; label: string; defaultConfig: Record<string, string> }> = [
  {
    type: 'split_delimiter',
    label: 'Split Delimiter',
    defaultConfig: { delimiter: ',', headers: 'col1,col2,col3' },
  },
  {
    type: 'kv_parse',
    label: 'Key=Value Parse',
    defaultConfig: { pairSep: ',', kvSep: '=' },
  },
  {
    type: 'json_parse',
    label: 'JSON Parse',
    defaultConfig: {},
  },
  {
    type: 'regex_extract',
    label: 'Regex Named Groups',
    defaultConfig: { pattern: 'T:(?<temp>[\\d.]+).*H:(?<humidity>[\\d.]+)', flags: '' },
  },
  {
    type: 'modbus_map',
    label: 'Modbus Register Map',
    defaultConfig: { mapping: 'voltage:0.1,current:0.01,powerW:1' },
  },
  {
    type: 'scale_math',
    label: 'Scale & Offset Math',
    defaultConfig: { field: 'temp', multiplier: '1', offset: '0' },
  },
  {
    type: 'threshold_flag',
    label: 'Threshold Boolean Flag',
    defaultConfig: { field: 'temp', operator: '>', threshold: '35', outputField: 'alert' },
  },
  {
    type: 'multi_target_split',
    label: '1-Line Multi-Target Split',
    defaultConfig: { segmentSep: ';', pairSep: ',', kvSep: '=' },
  },
];

export function ParserWorkbenchPane({
  parserMode,
  onChangeParserMode,
  parserScript,
  onChangeParserScript,
  parserBlocks,
  onChangeParserBlocks,
  parserError,
  parsedRecords,
  onReparse,
  onApplyPreset,
  onAskAiParser,
}: ParserWorkbenchPaneProps) {
  const [selectedAddBlock, setSelectedAddBlock] = useState<BlockType>('split_delimiter');

  const lines = useMemo(() => parserScript.split('\n'), [parserScript]);

  const columns = useMemo(() => {
    const set = new Set<string>();
    const recent = parsedRecords.slice(-40);
    for (const r of recent) {
      Object.keys(r.fields).forEach((k) => set.add(k));
    }
    return Array.from(set);
  }, [parsedRecords]);

  const recentRows = useMemo(() => parsedRecords.slice(-50).reverse(), [parsedRecords]);

  const handleAddBlock = () => {
    const def = BLOCK_CATALOG.find((b) => b.type === selectedAddBlock);
    if (!def) return;
    const next: BlockRule = {
      id: `blk-${Date.now()}`,
      type: def.type,
      enabled: true,
      label: def.label,
      config: { ...def.defaultConfig },
    };
    onChangeParserBlocks([...parserBlocks, next]);
  };

  const moveBlock = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= parserBlocks.length) return;
    const copy = [...parserBlocks];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    onChangeParserBlocks(copy);
  };

  return (
    <section className="flex flex-col h-full min-h-0 bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
      {/* Parser Editor Header */}
      <div className="shrink-0 px-3.5 py-2.5 border-b border-slate-200/80 dark:border-slate-800 bg-[#F8FAFD] dark:bg-[#131C31] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md">
            <button
              type="button"
              onClick={() => onChangeParserMode('script')}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                parserMode === 'script'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Code2 className="w-3.5 h-3.5 text-indigo-500" />
              <span>Code Script</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeParserMode('blocks')}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                parserMode === 'blocks'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Blocks className="w-3.5 h-3.5 text-teal-500" />
              <span>Block Builder</span>
            </button>
          </div>

          <select
            onChange={(e) => {
              if (e.target.value) onApplyPreset(e.target.value);
            }}
            defaultValue=""
            className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200 cursor-pointer"
            aria-label="Load parser preset"
          >
            <option value="" disabled>
              Load Preset...
            </option>
            {PARSER_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onAskAiParser}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5" />
            <span>AI Write Parser</span>
          </button>

          <button
            type="button"
            onClick={onReparse}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
          >
            <Play className="w-3 h-3" />
            <span>Apply & Parse</span>
          </button>
        </div>
      </div>

      {/* Top Half: Code Editor OR Visual Block Script Builder */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {parserMode === 'script' ? (
          <div className="flex-1 min-h-0 flex flex-col bg-[#FAFBFD] dark:bg-[#0B1120]">
            <div className="px-3 py-1.5 border-b border-slate-200/70 dark:border-slate-800/80 text-[11px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-3">
              <span>fn(frame, helpers)</span>
              <span>·</span>
              <span>frame.text, frame.hex, frame.modbus</span>
              <span>·</span>
              <span>return object | object[] | null</span>
            </div>

            <div className="flex-1 min-h-0 overflow-auto relative">
              <div className="flex min-h-full items-stretch">
                <div
                  aria-hidden="true"
                  className="py-3 px-2.5 text-right font-mono text-xs leading-6 text-slate-400 dark:text-slate-600 bg-slate-100/70 dark:bg-slate-900/60 border-r border-slate-200/70 dark:border-slate-800 select-none shrink-0 tabular-nums"
                >
                  {lines.map((_, idx) => (
                    <div key={idx}>{idx + 1}</div>
                  ))}
                </div>

                <textarea
                  value={parserScript}
                  onChange={(e) => onChangeParserScript(e.target.value)}
                  rows={Math.max(10, lines.length)}
                  spellCheck={false}
                  className="flex-1 w-full p-3 font-mono text-xs leading-6 bg-transparent text-slate-900 dark:text-slate-100 resize-none overflow-hidden focus:outline-none whitespace-pre"
                />
              </div>
            </div>

            {parserError && (
              <div className="px-3 py-1.5 text-xs font-mono text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-t border-rose-200 dark:border-rose-900">
                {parserError}
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 bg-[#FAFBFD] dark:bg-[#0B1120] space-y-2.5">
            <div className="flex items-center gap-2 pb-1">
              <select
                value={selectedAddBlock}
                onChange={(e) => setSelectedAddBlock(e.target.value as BlockType)}
                className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
              >
                {BLOCK_CATALOG.map((item) => (
                  <option key={item.type} value={item.type}>
                    {item.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddBlock}
                className="flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Block</span>
              </button>
            </div>

            {parserBlocks.map((block, index) => (
              <div
                key={block.id}
                className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={block.enabled}
                      onChange={(e) => {
                        const updated = [...parserBlocks];
                        updated[index] = { ...block, enabled: e.target.checked };
                        onChangeParserBlocks(updated);
                      }}
                      className="rounded border-slate-300 text-indigo-600 cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      0{index + 1}. {block.label}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">{block.type}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => moveBlock(index, -1)}
                      className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 cursor-pointer"
                      title="Move block up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === parserBlocks.length - 1}
                      onClick={() => moveBlock(index, 1)}
                      className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 cursor-pointer"
                      title="Move block down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeParserBlocks(parserBlocks.filter((b) => b.id !== block.id))}
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                      title="Remove block"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {Object.entries(block.config).map(([cfgKey, cfgVal]) => (
                    <label key={cfgKey} className="flex flex-col gap-1">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">{cfgKey}</span>
                      <input
                        type="text"
                        value={cfgVal}
                        onChange={(e) => {
                          const updated = [...parserBlocks];
                          updated[index] = {
                            ...block,
                            config: { ...block.config, [cfgKey]: e.target.value },
                          };
                          onChangeParserBlocks(updated);
                        }}
                        className="px-2.5 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-slate-900 dark:text-slate-100"
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Bottom Half: Live Tabular Output */}
        <div className="h-[44%] min-h-[170px] border-t border-slate-200 dark:border-slate-800 flex flex-col bg-white dark:bg-[#0F172A]">
          <div className="shrink-0 px-3.5 py-2 border-b border-slate-200/80 dark:border-slate-800 bg-[#F8FAFD] dark:bg-[#131C31] flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Parsed Tabular Output
            </span>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {parsedRecords.length.toLocaleString()} rows · {columns.length} columns
            </span>
          </div>

          <div className="flex-1 min-h-0 overflow-auto">
            {recentRows.length === 0 ? (
              <div className="h-full flex items-center justify-center p-4 text-xs text-slate-500 dark:text-slate-400">
                No parsed tabular rows yet. Connect a serial stream and apply a parser.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2 font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      Frame
                    </th>
                    {columns.map((col) => (
                      <th
                        key={col}
                        className="px-3 py-2 font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {recentRows.map((row) => (
                    <tr
                      key={row.id}
                      className="hover:bg-indigo-50/40 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-3 py-1.5 text-slate-400 dark:text-slate-500 whitespace-nowrap">
                        #{row.frameId}
                      </td>
                      {columns.map((col) => {
                        const val = row.fields[col];
                        const isBool = typeof val === 'boolean';
                        return (
                          <td
                            key={col}
                            className={`px-3 py-1.5 whitespace-nowrap ${
                              isBool
                                ? val
                                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                  : 'text-slate-400 dark:text-slate-500'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {val === undefined || val === null ? '—' : String(val)}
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
      </div>
    </section>
  );
}
