import {
  FileVideo,
  Image as ImageIcon,
  Layers,
  Music,
  Scissors,
  Shield,
} from 'lucide-react';

const FEATURES = [
  {
    title: 'Multi-Quality Video Downloads',
    description:
      'Choose from 360p up to 4K (2160p) when available, in MP4 or WebM, without showing unavailable resolutions.',
    icon: FileVideo,
  },
  {
    title: 'Precision Video Trimmer',
    description:
      'Preview clips in-browser, drag start/end handles, and export only the exact seconds you need using FFmpeg.',
    icon: Scissors,
  },
  {
    title: 'Audio Extraction',
    description:
      'Extract clean MP3 (128/192/320 kbps) or lossless WAV audio tracks from any supported video.',
    icon: Music,
  },
  {
    title: 'Thumbnail Downloader',
    description:
      'Grab high-resolution video thumbnails in a single click for reference or creative workflows.',
    icon: ImageIcon,
  },
  {
    title: 'Batch Queue & Converter',
    description:
      'Queue multiple URLs with safe concurrency or convert local video files between MP4, WebM, MP3, and WAV.',
    icon: Layers,
  },
  {
    title: 'Privacy & Auto-Cleanup',
    description:
      'No account required. Temporary processed files are automatically deleted from the server after retention.',
    icon: Shield,
  },
];

export function Features() {
  return (
    <section id="features" className="py-16 sm:py-20 border-t border-[#262C38]/60">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Built for Speed, Control & Simplicity
          </h2>
          <p className="mt-3 text-sm sm:text-base text-[#A0A7B5]">
            Everything you need to analyze, trim, convert, and download media cleanly.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="rounded-2xl border border-[#262C38] bg-[#171C26] p-6 hover:border-[#7657FF]/40 transition-colors"
              >
                <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-[#26D9C3]/10 text-[#26D9C3]">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="font-display text-base font-bold text-white mb-2">
                  {f.title}
                </h3>
                <p className="text-sm text-[#A0A7B5] leading-relaxed">
                  {f.description}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

