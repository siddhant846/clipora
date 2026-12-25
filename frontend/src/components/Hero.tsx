import { motion } from 'framer-motion';
import {
  FileText,
  Globe,
  PlaySquare,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Video,
} from 'lucide-react';
import { URLInput } from './URLInput';

interface HeroProps {
  url: string;
  onChangeUrl: (val: string) => void;
  onAnalyze: (targetUrl?: string) => void;
  isAnalyzing: boolean;
  error: string | null;
  onOpenTranscribe: () => void;
  onOpenConverter: () => void;
}

const QUICK_PLATFORMS = [
  { name: 'YouTube', icon: PlaySquare },
  { name: 'Vimeo', icon: Video },
  { name: 'X (Twitter)', icon: Radio },
  { name: 'Reddit', icon: Globe },
  { name: 'Dailymotion', icon: PlaySquare },
  { name: 'TikTok', icon: Video },
];

export function Hero({
  url,
  onChangeUrl,
  onAnalyze,
  isAnalyzing,
  error,
  onOpenTranscribe,
  onOpenConverter,
}: HeroProps) {
  return (
    <section id="home" className="relative overflow-hidden pt-16 pb-12 sm:pt-24 sm:pb-16">
      {/* Subtle ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-72 w-[640px] rounded-full bg-[#7657FF]/12 blur-[120px]"
      />

      <div className="relative mx-auto max-w-5xl px-4 sm:px-6 text-center">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="inline-flex items-center gap-2 rounded-full border border-[#262C38] bg-[#11151D] px-3.5 py-1 text-xs font-medium text-[#A0A7B5] mb-6"
        >
          <span className="h-2 w-2 rounded-full bg-[#26D9C3]" />
          Fast video analysis, quality selection & frame-level trimming
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.05 }}
          className="font-display text-4xl sm:text-5xl md:text-6xl font-extrabold tracking-tight text-white leading-[1.1]"
        >
          Your Videos. Your Way.{' '}
          <span className="bg-gradient-to-r from-[#7657FF] to-[#26D9C3] bg-clip-text text-transparent">
            Your Download.
          </span>
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.1 }}
          className="mx-auto mt-5 max-w-2xl text-base sm:text-lg text-[#A0A7B5] leading-relaxed"
        >
          Download videos from your favorite platforms, choose your preferred quality,
          and trim exactly the moments you need. Everything in one place.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.15 }}
          className="mt-9"
        >
          <URLInput
            url={url}
            onChangeUrl={onChangeUrl}
            onAnalyze={onAnalyze}
            isAnalyzing={isAnalyzing}
            error={error}
          />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.2 }}
          className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-3xl mx-auto text-left"
        >
          <button
            type="button"
            onClick={onOpenTranscribe}
            className="group flex items-center gap-3 rounded-2xl border border-[#26D9C3]/35 bg-[#171C26]/90 px-4 py-3.5 hover:border-[#26D9C3] hover:bg-[#1B2230] transition-all"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#26D9C3]/15 text-[#26D9C3] group-hover:scale-105 transition-transform">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">Transcribe to SRT</p>
              <p className="text-xs text-[#A0A7B5] truncate">Upload file or link (1/2/3 words)</p>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenConverter}
            className="group flex items-center gap-3 rounded-2xl border border-[#262C38] bg-[#171C26]/90 px-4 py-3.5 hover:border-[#7657FF]/60 hover:bg-[#1B2230] transition-all"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#7657FF]/15 text-[#A78BFA] group-hover:scale-105 transition-transform">
              <RefreshCw className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">Video Converter</p>
              <p className="text-xs text-[#A0A7B5] truncate">MP4, WebM, MP3, WAV</p>
            </div>
          </button>

          <a
            href="#ai-studio"
            className="group flex items-center gap-3 rounded-2xl border border-[#262C38] bg-[#171C26]/90 px-4 py-3.5 hover:border-[#7657FF]/60 hover:bg-[#1B2230] transition-all"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#7657FF]/25 to-[#26D9C3]/20 text-[#C4B5FD] group-hover:scale-105 transition-transform">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">AI Shorts Studio</p>
              <p className="text-xs text-[#A0A7B5] truncate">9:16 clips &amp; animated captions</p>
            </div>
          </a>
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.45, delay: 0.25 }}
          className="mt-7 flex flex-col items-center gap-4"
        >
          <div className="flex flex-wrap items-center justify-center gap-2">
            {QUICK_PLATFORMS.map((p) => {
              const Icon = p.icon;
              return (
                <span
                  key={p.name}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#262C38] bg-[#11151D]/80 px-2.5 py-1 text-xs text-[#A0A7B5]"
                >
                  <Icon className="h-3.5 w-3.5 text-[#7657FF]" />
                  {p.name}
                </span>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 text-xs text-[#A0A7B5]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#22C55E]" />
            <span>Free to use. No registration required.</span>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

