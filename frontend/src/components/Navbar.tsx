import { useState } from 'react';
import { History, Layers, Menu, Scissors, Settings, Sparkles, X } from 'lucide-react';
import { BRAND } from '../config/brand';

interface NavbarProps {
  historyCount: number;
  batchCount: number;
  hasCustomPath: boolean;
  onOpenHistory: () => void;
  onOpenBatch: () => void;
  onOpenConverter: () => void;
  onOpenTranscribe: () => void;
  onOpenSettings: () => void;
}

export function Navbar({
  historyCount,
  batchCount,
  hasCustomPath,
  onOpenHistory,
  onOpenBatch,
  onOpenConverter,
  onOpenTranscribe,
  onOpenSettings,
}: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks = [
    { label: 'Home', href: '#home' },
    { label: 'AI Studio', href: '#ai-studio', highlight: true },
    { label: 'How It Works', href: '#how-it-works' },
    { label: 'Supported Platforms', href: '#platforms' },
    { label: 'Features', href: '#features' },
    { label: 'FAQ', href: '#faq' },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-[#262C38]/80 bg-[#0B0D12]/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <a href="#home" className="flex items-center gap-2.5 group">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#7657FF] to-[#26D9C3] shadow-lg shadow-[#7657FF]/20 transition-transform group-hover:scale-105">
            <Scissors className="h-4 w-4 text-white" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-white">
            {BRAND.name}
          </span>
        </a>

        <nav className="hidden md:flex items-center gap-5 text-sm text-[#A0A7B5]">
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className={
                link.highlight
                  ? 'inline-flex items-center gap-1 rounded-full border border-[#7657FF]/40 bg-[#7657FF]/10 px-3 py-1 text-xs font-semibold text-[#C4B5FD] hover:bg-[#7657FF]/20 transition-colors'
                  : 'hover:text-white transition-colors'
              }
            >
              {link.highlight && <Sparkles className="h-3 w-3 text-[#26D9C3]" />}
              {link.label}
            </a>
          ))}
        </nav>

        <div className="hidden md:flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenTranscribe}
            className="rounded-lg border border-[#26D9C3]/35 bg-[#26D9C3]/10 px-3 py-1.5 text-xs font-semibold text-[#26D9C3] hover:bg-[#26D9C3]/20 transition-colors"
          >
            Transcribe
          </button>
          <button
            type="button"
            onClick={onOpenConverter}
            className="rounded-lg border border-[#262C38] bg-[#11151D] px-3 py-1.5 text-xs font-medium text-[#A0A7B5] hover:border-[#7657FF]/50 hover:text-white transition-colors"
          >
            Converter
          </button>
          <button
            type="button"
            onClick={onOpenBatch}
            className="relative flex items-center gap-1.5 rounded-lg border border-[#262C38] bg-[#11151D] px-3 py-1.5 text-xs font-medium text-[#A0A7B5] hover:border-[#7657FF]/50 hover:text-white transition-colors"
          >
            <Layers className="h-3.5 w-3.5 text-[#26D9C3]" />
            Queue
            {batchCount > 0 && (
              <span className="ml-0.5 rounded-full bg-[#7657FF] px-1.5 py-0.2 text-[10px] font-semibold text-white">
                {batchCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onOpenHistory}
            className="relative flex items-center gap-1.5 rounded-lg border border-[#262C38] bg-[#11151D] px-3 py-1.5 text-xs font-medium text-[#A0A7B5] hover:border-[#7657FF]/50 hover:text-white transition-colors"
          >
            <History className="h-3.5 w-3.5 text-[#7657FF]" />
            History
            {historyCount > 0 && (
              <span className="ml-0.5 rounded-full bg-[#262C38] px-1.5 py-0.2 text-[10px] font-semibold text-white">
                {historyCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            title="Download Path Settings"
            aria-label="Settings"
            className="relative flex items-center gap-1.5 rounded-lg border border-[#262C38] bg-[#11151D] px-2.5 py-1.5 text-xs font-medium text-[#A0A7B5] hover:border-[#26D9C3]/50 hover:text-white transition-colors"
          >
            <Settings className="h-3.5 w-3.5 text-[#26D9C3]" />
            <span>Settings</span>
            {hasCustomPath && (
              <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          className="md:hidden rounded-lg border border-[#262C38] bg-[#11151D] p-2 text-[#A0A7B5] hover:text-white"
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-[#262C38] bg-[#11151D] px-4 py-4 space-y-3">
          <div className="flex flex-col space-y-2">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-lg px-3 py-2 text-sm text-[#A0A7B5] hover:bg-[#171C26] hover:text-white"
              >
                {link.label}
              </a>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-2 border-t border-[#262C38]">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenTranscribe();
              }}
              className="flex-1 rounded-lg border border-[#26D9C3]/40 bg-[#26D9C3]/10 px-3 py-2 text-xs font-semibold text-[#26D9C3]"
            >
              Transcribe
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenConverter();
              }}
              className="flex-1 rounded-lg border border-[#262C38] bg-[#171C26] px-3 py-2 text-xs font-medium text-white"
            >
              Converter
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenBatch();
              }}
              className="flex-1 rounded-lg border border-[#262C38] bg-[#171C26] px-3 py-2 text-xs font-medium text-white"
            >
              Queue ({batchCount})
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenHistory();
              }}
              className="flex-1 rounded-lg border border-[#262C38] bg-[#171C26] px-3 py-2 text-xs font-medium text-white"
            >
              History ({historyCount})
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenSettings();
              }}
              className="flex-1 rounded-lg border border-[#262C38] bg-[#171C26] px-3 py-2 text-xs font-medium text-white"
            >
              Settings
            </button>
          </div>
        </div>
      )}
    </header>
  );
}

