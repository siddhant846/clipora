import { motion } from 'framer-motion';
import { ClipboardCopy, Download, SlidersHorizontal } from 'lucide-react';

const STEPS = [
  {
    step: 'STEP 1',
    title: 'Copy Video URL',
    description:
      'Copy the link of any publicly accessible video from YouTube, Vimeo, X, Reddit, or other supported platforms.',
    icon: ClipboardCopy,
  },
  {
    step: 'STEP 2',
    title: 'Choose Quality or Clip',
    description:
      'Paste the URL into Clipora, pick your preferred resolution or audio format, or trim the exact start and end timestamps.',
    icon: SlidersHorizontal,
  },
  {
    step: 'STEP 3',
    title: 'Process & Download',
    description:
      'Our backend processes your video or trimmed clip with FFmpeg and delivers a clean file directly to your device.',
    icon: Download,
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="py-16 sm:py-20 border-t border-[#262C38]/60">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            How It Works
          </h2>
          <p className="mt-3 text-sm sm:text-base text-[#A0A7B5]">
            Three simple steps from link to finished video or custom clip.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {STEPS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={item.step}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.35, delay: idx * 0.08 }}
                className="rounded-2xl border border-[#262C38] bg-[#171C26] p-6 hover:border-[#7657FF]/50 transition-colors"
              >
                <div className="flex items-center justify-between mb-5">
                  <span className="font-mono text-xs font-semibold tracking-wider text-[#26D9C3]">
                    {item.step}
                  </span>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#7657FF]/15 text-[#7657FF]">
                    <Icon className="h-5 w-5" />
                  </div>
                </div>
                <h3 className="font-display text-lg font-bold text-white mb-2">
                  {item.title}
                </h3>
                <p className="text-sm text-[#A0A7B5] leading-relaxed">
                  {item.description}
                </p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

