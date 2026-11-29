import { useCallback, useEffect, useState } from 'react';
import { AiCopilotDrawer } from './components/AiCopilotDrawer';
import { DatabaseInspectorView } from './components/DatabaseInspectorView';
import { DashboardView } from './components/DashboardView';
import { FlowPipelineView } from './components/FlowPipelineView';
import { ParserWorkbenchPane } from './components/ParserWorkbenchPane';
import { SerialMonitorPane } from './components/SerialMonitorPane';
import { SerialToolbar } from './components/SerialToolbar';
import { TopBar, WorkspaceTab } from './components/TopBar';
import { usePipelineRunner } from './hooks/usePipelineRunner';
import { useSerialEngine } from './hooks/useSerialEngine';
import {
  AiAgentAction,
  AiProviderStatus,
  BlockRule,
  ChatMessage,
  DashboardWidget,
  FlowEdge,
  FlowNode,
} from './types/serial';
import { DEFAULT_FLOW_EDGES, DEFAULT_FLOW_NODES, DEFAULT_WIDGETS } from './utils/defaults';
import { normalizeAiFlowGraph } from './utils/flowLayout';
import { PARSER_PRESETS } from './utils/parserEngine';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('workbench');
  const [aiOpen, setAiOpen] = useState(false);

  const [parserMode, setParserMode] = useState<'script' | 'blocks'>('script');
  const [parserScript, setParserScript] = useState<string>(PARSER_PRESETS[0].script);
  const [parserBlocks, setParserBlocks] = useState<BlockRule[]>(PARSER_PRESETS[0].blocks);

  const [widgets, setWidgets] = useState<DashboardWidget[]>(DEFAULT_WIDGETS);

  const [flowNodes, setFlowNodes] = useState<FlowNode[]>(DEFAULT_FLOW_NODES);
  const [flowEdges, setFlowEdges] = useState<FlowEdge[]>(DEFAULT_FLOW_EDGES);
  const [pipelineActive, setPipelineActive] = useState<boolean>(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiProviderStatus, setAiProviderStatus] = useState<AiProviderStatus | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      timestamp: Date.now(),
      text: 'Halo! Saya SerialRouter Copilot. Hubungkan port USB Serial / RS485 Anda, lalu Anda dapat meminta saya membuat script parser dari data serial yang masuk, membangun dashboard dari prompt atau sketsa gambar, maupun menyusun flow integrasi Batch/Hold ke DB, HTTP, dan MQTT.',
    },
  ]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    if (!aiOpen) return;
    let active = true;
    fetch('/api/ai/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((status: AiProviderStatus | null) => {
        if (active && status) {
          setAiProviderStatus(status);
        }
      })
      .catch(() => {
        // ignore transient fetch errors
      });
    return () => {
      active = false;
    };
  }, [aiOpen]);

  const pipeline = usePipelineRunner(flowNodes, flowEdges, pipelineActive);

  const serial = useSerialEngine({
    parserMode,
    parserScript,
    parserBlocks,
    onParsedBatch: pipeline.ingestRecordsToPipeline,
  });

  const handleApplyPreset = useCallback(
    (presetId: string) => {
      const preset = PARSER_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      setParserScript(preset.script);
      setParserBlocks(preset.blocks);
      void serial.updateConfig({
        protocolMode: preset.protocolMode,
      });
    },
    [serial]
  );

  const handleExportCsv = useCallback(() => {
    const rows = serial.parsedRecords;
    if (rows.length === 0) return;
    const cols = Array.from(new Set(rows.flatMap((r) => Object.keys(r.fields))));
    const header = ['frameId', 'timestamp', ...cols].join(',');
    const body = rows.map((r) =>
      [
        r.frameId,
        new Date(r.timestamp).toISOString(),
        ...cols.map((c) => {
          const val = r.fields[c];
          if (val === undefined || val === null) return '';
          const s = String(val);
          return s.includes(',') ? `"${s.replace(/"/g, '""')}"` : s;
        }),
      ].join(',')
    );
    const blob = new Blob([[header, ...body].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `serialrouter-export-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [serial.parsedRecords]);

  const sendAiMessage = useCallback(
    async (
      prompt: string,
      image?: { base64: string; mimeType: string; dataUrl: string }
    ) => {
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: prompt,
        imageDataUrl: image?.dataUrl,
        timestamp: Date.now(),
      };
      setChatMessages((prev) => [...prev, userMsg]);
      setAiLoading(true);

      try {
        const recentFrames = serial.frames.slice(-10);
        const recentCols = Array.from(
          new Set(serial.parsedRecords.slice(-15).flatMap((r) => Object.keys(r.fields)))
        );

        const res = await fetch('/api/ai/agent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt,
            history: chatMessages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
            imageBase64: image?.base64,
            imageMimeType: image?.mimeType,
            context: {
              protocolMode: serial.config.protocolMode,
              sampleLines: recentFrames.map((f) => f.text).filter(Boolean),
              sampleHex: recentFrames.map((f) => f.hex).filter(Boolean),
              currentParserScript: parserScript,
              parsedColumns: recentCols,
              currentWidgets: widgets,
              currentFlow: { nodes: flowNodes, edges: flowEdges },
            },
          }),
        });

        const data = (await res.json()) as {
          reply?: string;
          action?: AiAgentAction;
          provider?: 'gemini' | 'openai-compatible';
          model?: string;
          fallbackFrom?: 'gemini' | 'openai-compatible';
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || 'AI request failed.');
        }

        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply || 'Done.',
          action: data.action,
          provider: data.provider,
          model: data.model,
          fallbackFrom: data.fallbackFrom,
          timestamp: Date.now(),
        };
        setChatMessages((prev) => [...prev, assistantMsg]);
      } catch (err) {
        const errMsg: ChatMessage = {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to reach AI Copilot.',
          timestamp: Date.now(),
          error: true,
        };
        setChatMessages((prev) => [...prev, errMsg]);
      } finally {
        setAiLoading(false);
      }
    },
    [
      chatMessages,
      flowEdges,
      flowNodes,
      parserScript,
      serial.config.protocolMode,
      serial.frames,
      serial.parsedRecords,
      widgets,
    ]
  );

  const handleApplyAiAction = useCallback(
    (msgId: string, action: AiAgentAction) => {
      if (action.parserScript) {
        setParserMode('script');
        setParserScript(action.parserScript);
        serial.reparseExistingFrames({
          parserMode: 'script',
          parserScript: action.parserScript,
        });
      }
      if (action.widgets && action.widgets.length > 0) {
        setWidgets(action.widgets);
        if (action.type === 'dashboard') setActiveTab('dashboard');
      }
      if (action.flowNodes && action.flowNodes.length > 0) {
        const arranged = normalizeAiFlowGraph(action.flowNodes, action.flowEdges || []);
        setFlowNodes(arranged.nodes);
        setFlowEdges(arranged.edges);
        if (action.type === 'flow') setActiveTab('flow');
      }
      setChatMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, applied: true } : m))
      );
    },
    [serial]
  );

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#F4F7FB] text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        isConnected={serial.isConnected}
        onConnectUsb={() => void serial.connectUsbPort()}
        onDisconnect={() => void serial.disconnectPort()}
        aiOpen={aiOpen}
        onToggleAi={() => setAiOpen((v) => !v)}
      />

      <SerialToolbar
        config={serial.config}
        onUpdateConfig={(patch) => void serial.updateConfig(patch)}
        isConnected={serial.isConnected}
        portLabel={serial.portLabel}
        serialBlockedByPolicy={serial.serialBlockedByPolicy}
        hasParsedRecords={serial.parsedRecords.length > 0}
        hasFrames={serial.frames.length > 0}
        isPaused={serial.isPaused}
        onTogglePause={() => serial.setIsPaused((p) => !p)}
        onClear={serial.clearBuffers}
        onExportCsv={handleExportCsv}
        onAutoDetectBaud={() => void serial.runAutoDetectBaud()}
        autoDetectState={serial.autoDetectState}
        stats={serial.stats}
        connectionError={serial.connectionError}
      />

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {activeTab === 'workbench' && (
            <div className="flex-1 min-h-0 p-3.5 grid grid-cols-1 lg:grid-cols-2 gap-3.5 overflow-hidden">
              <SerialMonitorPane
                frames={serial.frames}
                protocolMode={serial.config.protocolMode}
                isConnected={serial.isConnected}
                webSerialSupported={serial.webSerialSupported}
                serialBlockedByPolicy={serial.serialBlockedByPolicy}
                grantedPorts={serial.grantedPorts}
                onConnectUsb={() => void serial.connectUsbPort()}
                onConnectGrantedPort={(port) => void serial.connectGrantedPort(port)}
                onSendTx={serial.sendTxBytes}
              />
              <ParserWorkbenchPane
                parserMode={parserMode}
                onChangeParserMode={setParserMode}
                parserScript={parserScript}
                onChangeParserScript={setParserScript}
                parserBlocks={parserBlocks}
                onChangeParserBlocks={setParserBlocks}
                parserError={serial.parserError}
                parsedRecords={serial.parsedRecords}
                onReparse={serial.reparseExistingFrames}
                onApplyPreset={handleApplyPreset}
                onAskAiParser={() => setAiOpen(true)}
              />
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              widgets={widgets}
              onChangeWidgets={setWidgets}
              parsedRecords={serial.parsedRecords}
              theme={theme}
              onOpenAiDashboard={() => setAiOpen(true)}
            />
          )}

          {activeTab === 'flow' && (
            <FlowPipelineView
              nodes={flowNodes}
              edges={flowEdges}
              onChangeFlow={(nextNodes, nextEdges) => {
                setFlowNodes(nextNodes);
                setFlowEdges(nextEdges);
              }}
              pipelineActive={pipelineActive}
              onTogglePipeline={() => setPipelineActive((v) => !v)}
              nodeStats={pipeline.nodeStats}
              edgePulses={pipeline.edgePulses}
              logs={pipeline.logs}
              onFlushBatches={pipeline.flushAllBatches}
              onResetStats={pipeline.resetPipelineStats}
              onOpenAiFlow={() => setAiOpen(true)}
            />
          )}

          {activeTab === 'database' && <DatabaseInspectorView />}
        </main>

        <AiCopilotDrawer
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          messages={chatMessages}
          loading={aiLoading}
          providerStatus={aiProviderStatus}
          onSendMessage={(p, img) => void sendAiMessage(p, img)}
          onApplyAction={handleApplyAiAction}
        />
      </div>
    </div>
  );
}
