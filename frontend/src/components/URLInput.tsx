import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Clipboard, Link2, Loader2, Search, Sparkles, X } from 'lucide-react';
import { detectClientPlatformHint } from '../utils/format';

interface URLInputProps {
  url: string;
  onChangeUrl: (val: string) => void;
  onAnalyze: (targetUrl?: string) => void;
  isAnalyzing: boolean;
  error: string | null;
}

export function URLInput({
  url,
  onChangeUrl,
  onAnalyze,
  isAnalyzing,
  error,
}: URLInputProps) {
  const [focused, setFocused] = useState(false);
  const [clipboardSuggestion, setClipboardSuggestion] = useState<string | null>(null);

  const platformHint = url.trim() ? detectClientPlatformHint(url) : null;

  useEffect(() => {
    const checkClipboard = async () => {
      if (!navigator.clipboard?.readText) return;
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (text && text !== url && detectClientPlatformHint(text)) {
          setClipboardSuggestion(text);
        }
      } catch {
        // Clipboard permission not granted until user interacts; silent fallback
      }
    };
    window.addEventListener('focus', checkClipboard);
    return () => window.removeEventListener('focus', checkClipboard);
  }, [url]);

  const handlePasteClick = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) {
        onChangeUrl(text);
        setClipboardSuggestion(null);
      }
    } catch {
      // If browser blocks programmatic paste, focus input so user can Ctrl+V
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAnalyzing && url.trim()) {
      onAnalyze();
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto">
      <AnimatePresence>
        {clipboardSuggestion && clipboardSuggestion !== url && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[#7657FF]/30 bg-[#171C26]/90 px-3.5 py-2 text-xs"
          >
            <div className="flex items-center gap-2 truncate text-[#A0A7B5]">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#26D9C3]" />
              <span className="truncate">
                Detected link in clipboard:{' '}
                <strong className="text-white font-medium">{clipboardSuggestion}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onChangeUrl(clipboardSuggestion);
                  onAnalyze(clipboardSuggestion);
                  setClipboardSuggestion(null);
                }}
                className="rounded-lg bg-[#7657FF] px-2.5 py-1 font-medium text-white hover:bg-[#6646f5] transition-colors"
              >
                Paste & Analyze
              </button>
              <button
                type="button"
                onClick={() => setClipboardSuggestion(null)}
                className="text-[#A0A7B5] hover:text-white"
                aria-label="Dismiss clipboard suggestion"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <form onSubmit={handleSubmit}>
        <div
          className={`relative flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-2xl border bg-[#11151D] p-2 transition-all duration-200 ${
            focused
              ? 'border-[#7657FF] shadow-[0_0_0_3px_rgba(118,87,255,0.18)]'
              : 'border-[#262C38] hover:border-[#363E4F]'
          }`}
        >
          <div className="relative flex flex-1 items-center">
            <Link2 className="ml-3 h-5 w-5 shrink-0 text-[#A0A7B5]" />
            <input
              type="url"
              value={url}
              onChange={(e) => onChangeUrl(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder="Paste a video URL from YouTube, Vimeo, X, Reddit, TikTok..."
              className="w-full bg-transparent px-3 py-3 text-sm sm:text-base text-white placeholder-[#A0A7B5]/60 focus:outline-none"
              aria-label="Video URL"
            />
            {platformHint && (
              <span className="hidden sm:inline-flex shrink-0 items-center rounded-md border border-[#26D9C3]/30 bg-[#26D9C3]/10 px-2 py-0.5 text-[11px] font-medium text-[#26D9C3] mr-2">
                {platformHint}
              </span>
            )}
            {url && (
              <button
                type="button"
                onClick={() => onChangeUrl('')}
                className="mr-1 rounded-lg p-1.5 text-[#A0A7B5] hover:bg-[#171C26] hover:text-white transition-colors"
                aria-label="Clear URL"
                title="Clear"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePasteClick}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[#262C38] bg-[#171C26] px-3.5 py-3 text-xs sm:text-sm font-medium text-[#A0A7B5] hover:border-[#363E4F] hover:text-white transition-colors"
              title="Paste from clipboard"
            >
              <Clipboard className="h-4 w-4" />
              <span>Paste</span>
            </button>

            <button
              type="submit"
              disabled={isAnalyzing || !url.trim()}
              className="flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl bg-[#7657FF] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-[#7657FF]/25 hover:bg-[#6747f5] disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-[0.99]"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  <span>Analyze Video</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {error && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-3 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-sm text-[#FCA5A5] text-left"
        >
          {error}
        </motion.div>
      )}
    </div>
  );
}

