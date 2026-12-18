import { useState } from 'react';
import { Download, Layers, Loader2, Play, Plus, Trash2, X } from 'lucide-react';
import type { BatchItem } from '../types/media';
import {
  analyzeVideo,
  pollJobUntilDone,
  startVideoDownload,
  triggerFileDownload,
} from '../services/api';

interface BatchQueueModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: BatchItem[];
  setItems: React.Dispatch<React.SetStateAction<BatchItem[]>>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const MAX_BATCH_ITEMS = 5;

export function BatchQueueModal({
  isOpen,
  onClose,
  items,
  setItems,
  onNotify,
}: BatchQueueModalProps) {
  const [newUrl, setNewUrl] = useState('');
  const [isRunning, setIsRunning] = useState(false);

  if (!isOpen) return null;

  const addItem = () => {
    const trimmed = newUrl.trim();
    if (!trimmed) return;
    if (items.length >= MAX_BATCH_ITEMS) {
      onNotify('info', `Batch queue is limited to ${MAX_BATCH_ITEMS} items to prevent server overload.`);
      return;
    }
    if (items.some((i) => i.url === trimmed)) {
      onNotify('info', 'This URL is already in the queue.');
      return;
    }
    setItems((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        url: trimmed,
        quality: 'best',
        format: 'mp4',
        status: 'queued',
        progress: 0,
        message: 'Waiting in queue',
      },
    ]);
    setNewUrl('');
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
  };

  const updateItem = (id: string, patch: Partial<BatchItem>) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  };

  const processQueue = async () => {
    if (isRunning) return;
    const pending = items.filter((i) => i.status === 'queued' || i.status === 'failed');
    if (pending.length === 0) return;

    setIsRunning(true);
    for (const item of pending) {
      try {
        updateItem(item.id, { status: 'analyzing', progress: 5, message: 'Analyzing...' });
        const meta = await analyzeVideo(item.url);
        updateItem(item.id, {
          title: meta.title,
          platform: meta.platform_name,
          status: 'pending',
          message: 'Starting download...',
        });

        const { job_id } = await startVideoDownload(item.url, item.quality, item.format, meta.title);
        const done = await pollJobUntilDone(job_id, (st) => {
          updateItem(item.id, {
            status: st.status,
            progress: st.progress,
            message: st.message,
          });
        });

        if (done.download_url) {
          updateItem(item.id, {
            status: 'completed',
            progress: 100,
            message: 'Ready',
            downloadUrl: done.download_url,
            filename: done.filename || `clipora.${item.format}`,
          });
          triggerFileDownload(done.download_url, done.filename);
        }
      } catch (err) {
        updateItem(item.id, {
          status: 'failed',
          error: err instanceof Error ? err.message : 'Failed',
          message: err instanceof Error ? err.message : 'Failed',
        });
      }
    }
    setIsRunning(false);
    onNotify('success', 'Batch queue finished processing.');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-[#262C38] bg-[#171C26] p-6 shadow-2xl space-y-5 max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Layers className="h-5 w-5 text-[#26D9C3]" />
            <div>
              <h3 className="font-display text-lg font-bold text-white">Batch Download Queue</h3>
              <p className="text-xs text-[#A0A7B5]">Up to {MAX_BATCH_ITEMS} URLs processed safely.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-[#A0A7B5] hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex gap-2">
          <input
            type="url"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addItem()}
            placeholder="Paste another video URL..."
            className="flex-1 rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2.5 text-sm text-white placeholder-[#A0A7B5]/60 focus:border-[#7657FF] focus:outline-none"
          />
          <button
            type="button"
            onClick={addItem}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#262C38] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#363E4F]"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
          {items.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#A0A7B5]">
              Your batch queue is empty. Add URLs above or click "Add to Queue" on any analyzed video.
            </p>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-[#262C38] bg-[#11151D] p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white truncate">
                      {item.title || item.url}
                    </p>
                    <p className="text-xs text-[#A0A7B5] mt-0.5">
                      {item.platform ? `${item.platform} • ` : ''}
                      {item.quality} {item.format.toUpperCase()} — {item.message}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.downloadUrl && (
                      <button
                        type="button"
                        onClick={() => triggerFileDownload(item.downloadUrl!, item.filename)}
                        className="rounded-lg bg-[#22C55E]/15 p-1.5 text-[#22C55E] hover:bg-[#22C55E]/25"
                        title="Download file"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      disabled={isRunning}
                      className="rounded-lg p-1.5 text-[#A0A7B5] hover:text-[#EF4444] disabled:opacity-40"
                      title="Remove"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {(item.status === 'downloading' || item.status === 'processing' || item.status === 'analyzing') && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#262C38]">
                    <div
                      className="h-full bg-gradient-to-r from-[#7657FF] to-[#26D9C3] transition-all"
                      style={{ width: `${Math.max(5, item.progress)}%` }}
                    />
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#262C38]">
          <button
            type="button"
            onClick={processQueue}
            disabled={isRunning || items.every((i) => i.status === 'completed')}
            className="inline-flex items-center gap-2 rounded-xl bg-[#7657FF] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#6747f5] disabled:opacity-50"
          >
            {isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            <span>{isRunning ? 'Processing Queue...' : 'Start Queue'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

