import { useEffect, useRef, useState } from 'react';
import type {
  AnalyzeResponse,
  BatchItem,
  HistoryItem,
  ToastMessage,
} from '../types/media';
import { analyzeVideo, getDownloadSettings } from '../services/api';
import { getActiveBrowserFolderId } from '../utils/localFolder';
import { Navbar } from '../components/Navbar';
import { Hero } from '../components/Hero';
import { VideoPreview } from '../components/VideoPreview';
import { DownloadPanel } from '../components/DownloadPanel';
import { VideoTrimmer } from '../components/VideoTrimmer';
import { AIStudioSection } from '../components/ai_studio/AIStudioSection';
import { HowItWorks } from '../components/HowItWorks';
import { PlatformGrid } from '../components/PlatformGrid';
import { Features } from '../components/Features';
import { FAQ } from '../components/FAQ';
import { Footer } from '../components/Footer';
import { ToastContainer } from '../components/Toast';
import { BatchQueueModal } from '../components/BatchQueueModal';
import { HistoryDrawer } from '../components/HistoryDrawer';
import { ConverterModal } from '../components/ConverterModal';
import { SettingsModal } from '../components/SettingsModal';
import { TranscribeModal } from '../components/TranscribeModal';

const HISTORY_KEY = 'clipora_download_history';

export function Home() {
  const [url, setUrl] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [showTrimmer, setShowTrimmer] = useState(false);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [batchOpen, setBatchOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [converterOpen, setConverterOpen] = useState(false);
  const [transcribeOpen, setTranscribeOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customDownloadPath, setCustomDownloadPath] = useState<string | null>(null);

  const trimmerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const browserId = getActiveBrowserFolderId();
    if (browserId) {
      setCustomDownloadPath(browserId);
    }
    getDownloadSettings()
      .then((res) => {
        if (!browserId && res.download_path) {
          setCustomDownloadPath(res.download_path);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 30)));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  const notify = (type: ToastMessage['type'], message: string) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const handleAnalyze = async (overrideUrl?: string) => {
    const target = (overrideUrl ?? url).trim();
    if (!target || isAnalyzing) return;

    setIsAnalyzing(true);
    setAnalyzeError(null);
    setShowTrimmer(false);

    try {
      const data = await analyzeVideo(target);
      setAnalysis(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze this URL.';
      setAnalyzeError(msg);
      setAnalysis(null);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleRecordHistory = (entry: Omit<HistoryItem, 'id' | 'timestamp'>) => {
    setHistory((prev) => [
      { ...entry, id: crypto.randomUUID(), timestamp: Date.now() },
      ...prev.slice(0, 29),
    ]);
  };

  const handleAddToBatch = (quality: string, format: 'mp4' | 'webm') => {
    if (!analysis) return;
    if (batchItems.length >= 5) {
      notify('info', 'Batch queue is limited to 5 items.');
      return;
    }
    if (batchItems.some((i) => i.url === analysis.url)) {
      notify('info', 'This video is already in your batch queue.');
      return;
    }
    setBatchItems((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        url: analysis.url,
        title: analysis.title,
        platform: analysis.platform_name,
        quality,
        format,
        status: 'queued',
        progress: 0,
        message: 'Waiting in queue',
      },
    ]);
    notify('success', 'Added to Batch Queue.');
  };

  const handleToggleTrimmer = () => {
    setShowTrimmer((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => {
          trimmerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
      }
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-[#0B0D12] text-white flex flex-col">
      <Navbar
        historyCount={history.length}
        batchCount={batchItems.length}
        hasCustomPath={!!customDownloadPath}
        onOpenHistory={() => setHistoryOpen(true)}
        onOpenBatch={() => setBatchOpen(true)}
        onOpenConverter={() => setConverterOpen(true)}
        onOpenTranscribe={() => setTranscribeOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="flex-1">
        <Hero
          url={url}
          onChangeUrl={setUrl}
          onAnalyze={handleAnalyze}
          isAnalyzing={isAnalyzing}
          error={analyzeError}
          onOpenTranscribe={() => setTranscribeOpen(true)}
          onOpenConverter={() => setConverterOpen(true)}
        />

        {(isAnalyzing || analysis) && (
          <section className="mx-auto max-w-4xl px-4 sm:px-6 pb-14 space-y-5">
            <VideoPreview analysis={analysis} isAnalyzing={isAnalyzing} />

            {analysis && !isAnalyzing && (
              <>
                <DownloadPanel
                  analysis={analysis}
                  showTrimmer={showTrimmer}
                  onToggleTrimmer={handleToggleTrimmer}
                  onAddToBatch={handleAddToBatch}
                  onNotify={notify}
                  onRecordHistory={handleRecordHistory}
                />

                {showTrimmer && (
                  <div ref={trimmerRef}>
                    <VideoTrimmer
                      analysis={analysis}
                      onNotify={notify}
                      onRecordHistory={handleRecordHistory}
                    />
                  </div>
                )}
              </>
            )}
          </section>
        )}

        <AIStudioSection onNotify={notify} />
        <HowItWorks />
        <PlatformGrid />
        <Features />
        <FAQ />
      </main>

      <Footer />

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      <BatchQueueModal
        isOpen={batchOpen}
        onClose={() => setBatchOpen(false)}
        items={batchItems}
        setItems={setBatchItems}
        onNotify={notify}
      />

      <HistoryDrawer
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        items={history}
        onClear={() => {
          setHistory([]);
          notify('info', 'Local history cleared.');
        }}
      />

      <ConverterModal
        isOpen={converterOpen}
        onClose={() => setConverterOpen(false)}
        onNotify={notify}
      />

      <TranscribeModal
        isOpen={transcribeOpen}
        onClose={() => setTranscribeOpen(false)}
        onNotify={notify}
        onRecordHistory={handleRecordHistory}
      />

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onNotify={notify}
        onPathUpdated={setCustomDownloadPath}
      />
    </div>
  );
}

