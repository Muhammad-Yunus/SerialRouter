import { Bot, Moon, Sun, Usb, XCircle } from 'lucide-react';
import { SerialRouterIcon } from './SerialRouterIcon';

export type WorkspaceTab = 'workbench' | 'dashboard' | 'flow' | 'database';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  isConnected: boolean;
  onConnectUsb: () => void;
  onDisconnect: () => void;
  aiOpen: boolean;
  onToggleAi: () => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'workbench', label: 'Serial & Parser' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'flow', label: 'Integration Flow' },
  { id: 'database', label: 'Database & Logs' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
  isConnected,
  onConnectUsb,
  onDisconnect,
  aiOpen,
  onToggleAi,
}: TopBarProps) {
  return (
    <header className="h-14 shrink-0 border-b border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/95 px-5 flex items-center justify-between gap-8">
      {/* Zone 1: Brand Wordmark with simplified dual-color icon */}
      <a
        href="#top"
        onClick={(e) => {
          e.preventDefault();
          onSelectTab('workbench');
        }}
        className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 flex items-center gap-2.5"
      >
        <SerialRouterIcon className="w-6 h-6 shrink-0" />
        <span>SerialRouter</span>
      </a>

      {/* Zone 2: Primary Navigation */}
      <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Workspace sections">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-sm ${
                active
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {item.label}
              {active && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-indigo-500 dark:bg-indigo-400 rounded-full" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Theme, AI Copilot, Primary Connect CTA */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'light' ? 'Switch to Dark Theme' : 'Switch to Soft Cool Light Theme'}
          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          aria-label="Toggle color theme"
        >
          {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onToggleAi}
          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            aiOpen
              ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <Bot className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
          <span>AI Copilot</span>
        </button>

        {isConnected ? (
          <button
            type="button"
            onClick={onDisconnect}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <XCircle className="w-4 h-4" />
            <span>Disconnect</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onConnectUsb}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Usb className="w-4 h-4" />
            <span>Connect USB</span>
          </button>
        )}
      </div>
    </header>
  );
}
