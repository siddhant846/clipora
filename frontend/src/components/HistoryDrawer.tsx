import { History, Trash2, X } from 'lucide-react';
import type { HistoryItem } from '../types/media';

interface HistoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: HistoryItem[];
  onClear: () => void;
}

export function HistoryDrawer({
  isOpen,
  onClose,
  items,
  onClear,
}: HistoryDrawerProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-md border-l border-[#262C38] bg-[#11151D] p-6 shadow-2xl flex flex-col h-full">
        <div className="flex items-center justify-between pb-4 border-b border-[#262C38]">
          <div className="flex items-center gap-2.5">
            <History className="h-5 w-5 text-[#7657FF]" />
            <div>
              <h3 className="font-display text-base font-bold text-white">
                Local Download History
              </h3>
              <p className="text-[11px] text-[#A0A7B5]">
                Stored only in your browser. Never sent to a server.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-[#A0A7B5] hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-4 space-y-2.5">
          {items.length === 0 ? (
            <p className="py-12 text-center text-sm text-[#A0A7B5]">
              No downloads recorded yet.
            </p>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-[#262C38] bg-[#171C26] p-3.5 space-y-1"
              >
                <p className="text-sm font-medium text-white line-clamp-1">{item.title}</p>
                <div className="flex items-center justify-between text-xs text-[#A0A7B5]">
                  <span>
                    {item.platform} • {item.qualityOrFormat}
                  </span>
                  <span>{new Date(item.timestamp).toLocaleTimeString()}</span>
                </div>
              </div>
            ))
          )}
        </div>

        {items.length > 0 && (
          <div className="pt-4 border-t border-[#262C38]">
            <button
              type="button"
              onClick={onClear}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 py-2.5 text-xs font-semibold text-[#FCA5A5] hover:bg-[#EF4444]/20"
            >
              <Trash2 className="h-4 w-4" />
              Clear Local History
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

