import { motion } from 'framer-motion';
import { Globe, PlaySquare, Radio, ShieldCheck, Video } from 'lucide-react';
import { URLInput } from './URLInput';

interface HeroProps {
  url: string;
  onChangeUrl: (val: string) => void;
  onAnalyze: (targetUrl?: string) => void;
  isAnalyzing: boolean;
  error: string | null;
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

