import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';

const FAQS = [
  {
    q: 'Is Clipora free?',
    a: 'Yes, Clipora is free to use with no subscription or hidden fees.',
  },
  {
    q: 'Do I need to create an account?',
    a: 'No. You can analyze, trim, and download publicly accessible videos immediately without signing up.',
  },
  {
    q: 'Which platforms are supported?',
    a: 'YouTube, Vimeo, Dailymotion, Reddit, and X (Twitter) are fully supported for public videos. TikTok, Instagram, Facebook, and Pinterest have limited support for public links, while LinkedIn and Snapchat are currently marked Coming Soon due to authentication restrictions.',
  },
  {
    q: 'Can I download videos in 1080p?',
    a: 'Yes. Clipora inspects the source video and lists all genuinely available resolutions—including 1080p, 1440p, and 2160p (4K) when provided by the source.',
  },
  {
    q: 'Can I download only a specific part of a video?',
    a: 'Yes! Click "Customize Clip" after analyzing a video to open the Interactive Video Trimmer. Set your start and end times, preview the clip, and download only that segment.',
  },
  {
    q: 'Can I extract audio?',
    a: 'Yes. You can extract audio directly to MP3 (128, 192, or 320 kbps) or WAV from any supported video.',
  },
  {
    q: 'Why is a particular video unavailable?',
    a: 'Videos that are private, age-restricted, behind a login wall, region-blocked, or DRM-protected cannot be accessed. Clipora never bypasses authentication or DRM controls.',
  },
  {
    q: 'Does Clipora store downloaded videos?',
    a: 'No. Processed files are stored temporarily only long enough to deliver your download and are automatically deleted after a short retention window.',
  },
  {
    q: 'Can I use Clipora on my mobile phone?',
    a: 'Yes. Clipora is designed mobile-first and works on Android, iPhone, tablets, laptops, and desktops, including touch-friendly timeline handles.',
  },
  {
    q: 'Is it legal to download videos?',
    a: 'Only download content that you own, have explicit permission to download, or are legally permitted to access under applicable copyright laws and platform terms.',
  },
];

export function FAQ() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section id="faq" className="py-16 sm:py-20 border-t border-[#262C38]/60 bg-[#11151D]/40">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <div className="text-center mb-10">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Frequently Asked Questions
          </h2>
          <p className="mt-3 text-sm sm:text-base text-[#A0A7B5]">
            Clear answers about capabilities, privacy, and responsible usage.
          </p>
        </div>

        <div className="space-y-3">
          {FAQS.map((item, idx) => {
            const isOpen = openIdx === idx;
            return (
              <div
                key={item.q}
                className="rounded-2xl border border-[#262C38] bg-[#171C26] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenIdx(isOpen ? null : idx)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
                >
                  <span className="font-display text-sm sm:text-base font-semibold text-white">
                    {item.q}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#A0A7B5] transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-[#26D9C3]' : ''
                    }`}
                  />
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <p className="px-5 pb-4 text-sm text-[#A0A7B5] leading-relaxed border-t border-[#262C38]/60 pt-3">
                        {item.a}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

