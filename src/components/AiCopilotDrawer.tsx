import { useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  Loader2,
  Send,
  Wand2,
  X,
} from 'lucide-react';
import { AiAgentAction, AiProviderStatus, ChatMessage } from '../types/serial';

import { SerialRouterIcon } from './SerialRouterIcon';

interface AiCopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  loading: boolean;
  providerStatus?: AiProviderStatus | null;
  onSendMessage: (prompt: string, image?: { base64: string; mimeType: string; dataUrl: string }) => void;
  onApplyAction: (msgId: string, action: AiAgentAction) => void;
  initialPromptDraft?: string;
}

export function AiCopilotDrawer({
  open,
  onClose,
  messages,
  loading,
  providerStatus,
  onSendMessage,
  onApplyAction,
}: AiCopilotDrawerProps) {
  const [input, setInput] = useState('');
  const [pendingImage, setPendingImage] = useState<{
    base64: string;
    mimeType: string;
    dataUrl: string;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleFile = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx > -1) {
        setPendingImage({
          base64: dataUrl.slice(commaIdx + 1),
          mimeType: file.type,
          dataUrl,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const submit = () => {
    if (!input.trim() && !pendingImage) return;
    const promptText =
      input.trim() ||
      'Analyze this uploaded engineering diagram/dashboard illustration and build matching Dashboard widgets and Parser configuration.';
    onSendMessage(promptText, pendingImage || undefined);
    setInput('');
    setPendingImage(null);
  };

  const quickPrompts = [
    {
      label: 'Create Parser from Serial',
      prompt: 'Buatkan script parser JavaScript yang optimal untuk sample serial data saat ini menjadi data tabular yang rapi.',
    },
    {
      label: 'Build Telemetry Dashboard',
      prompt: 'Buatkan layout visualization dashboard lengkap (Serial Plotter, Gauge, Status indicator, KPI, dan Table) sesuai kolom data yang sedang diparse.',
    },
    {
      label: 'Create DB + Batch + MQTT Flow',
      prompt: 'Buatkan node-based integration flow: Split 1 line ke beberapa target, Hold/Batch 10 record atau 3 detik ke Direct DB, serta streaming paralel ke HTTP Webhook dan MQTT.',
    },
  ];

  return (
    <aside className="w-[390px] max-w-full shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-col h-full">
      {/* Header */}
      <div className="shrink-0 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 bg-[#F8FAFD] dark:bg-[#131C31] space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center border border-slate-200 dark:border-slate-700">
              <SerialRouterIcon className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-xs font-bold text-slate-900 dark:text-slate-100">
                SerialRouter Copilot
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Parser · Sketch-to-Dashboard · Node Flow
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {providerStatus && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono">
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  providerStatus.primaryProvider === 'openai-compatible'
                    ? 'bg-sky-500'
                    : providerStatus.primaryProvider === 'gemini'
                      ? 'bg-indigo-500'
                      : 'bg-rose-500'
                }`}
              />
              <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                {providerStatus.primaryProvider === 'openai-compatible'
                  ? `OpenAI-Compatible (${providerStatus.openAiModel})`
                  : providerStatus.primaryProvider === 'gemini'
                    ? `Gemini (${providerStatus.geminiModel})`
                    : 'No AI Provider Configured'}
              </span>
            </div>
            {providerStatus.primaryProvider === 'openai-compatible' && providerStatus.geminiConfigured && (
              <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                Fallback: Gemini
              </span>
            )}
          </div>
        )}
      </div>

      {/* Quick Starters */}
      <div className="shrink-0 px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap gap-1.5">
        {quickPrompts.map((qp) => (
          <button
            key={qp.label}
            type="button"
            disabled={loading}
            onClick={() => onSendMessage(qp.prompt)}
            className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-indigo-50/80 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer disabled:opacity-50"
          >
            {qp.label}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col gap-2 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-indigo-600 text-white'
                  : msg.error
                    ? 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
                    : 'bg-[#F4F7FB] dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              {msg.imageDataUrl && (
                <img
                  src={msg.imageDataUrl}
                  alt="Uploaded diagram"
                  className="max-h-36 rounded-lg mb-2 border border-white/20 object-contain"
                />
              )}
              <div className="whitespace-pre-wrap">{msg.text}</div>

              {msg.role === 'assistant' && msg.provider && (
                <div className="mt-2 flex items-center gap-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      msg.fallbackFrom
                        ? 'bg-amber-500'
                        : msg.provider === 'openai-compatible'
                          ? 'bg-sky-500'
                          : 'bg-indigo-500'
                    }`}
                  />
                  <span>
                    {msg.fallbackFrom ? 'Fallback · ' : 'Provider · '}
                    {msg.provider === 'openai-compatible' ? 'OpenAI-Compatible' : 'Gemini'}
                    {msg.model ? ` (${msg.model})` : ''}
                  </span>
                </div>
              )}

              {msg.action && (
                <div className="mt-2.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-700/70 space-y-2">
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {msg.action.parserScript && <div>+ Parser script ready</div>}
                    {msg.action.widgets && <div>+ {msg.action.widgets.length} dashboard widget(s)</div>}
                    {msg.action.flowNodes && (
                      <div>
                        + {msg.action.flowNodes.length} flow node(s), {msg.action.flowEdges?.length ?? 0} wire(s)
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onApplyAction(msg.id, msg.action!)}
                    className={`w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      msg.applied
                        ? 'bg-emerald-600 text-white'
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                    }`}
                  >
                    {msg.applied ? <Check className="w-3.5 h-3.5" /> : <Wand2 className="w-3.5 h-3.5" />}
                    <span>{msg.applied ? 'Applied to Workspace' : 'Apply to Workspace'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
            <span>Synthesizing parser, dashboard, or pipeline...</span>
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="shrink-0 p-3 border-t border-slate-200/80 dark:border-slate-800 bg-[#F8FAFD] dark:bg-[#131C31] space-y-2">
        {pendingImage && (
          <div className="relative inline-block">
            <img
              src={pendingImage.dataUrl}
              alt="Sketch preview"
              className="h-16 rounded-lg border border-slate-200 dark:border-slate-700 object-cover"
            />
            <button
              type="button"
              onClick={() => setPendingImage(null)}
              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        <div className="flex items-end gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            title="Upload dashboard sketch or protocol diagram"
            className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <ImagePlus className="w-4 h-4" />
          </button>

          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={2}
            placeholder="Describe parser, upload dashboard sketch, or ask for DB/MQTT flow..."
            className="flex-1 px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />

          <button
            type="button"
            disabled={loading}
            onClick={submit}
            className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 cursor-pointer shrink-0"
            aria-label="Send to AI Copilot"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
