import { useEffect, useState } from 'react';
import {
  Camera,
  Clock,
  Film,
  Globe,
  MessageSquare,
  Play,
  Share2,
  Video,
} from 'lucide-react';
import type { PlatformInfo, PlatformStatus } from '../types/media';
import { fetchPlatforms } from '../services/api';

const ICON_MAP: Record<string, typeof Globe> = {
  youtube: Play,
  instagram: Camera,
  facebook: Share2,
  tiktok: Video,
  twitter: MessageSquare,
  reddit: Globe,
  pinterest: Camera,
  vimeo: Film,
  dailymotion: Play,
  linkedin: Share2,
  snapchat: Clock,
};

function statusStyle(status: PlatformStatus) {
  if (status === 'supported') {
    return {
      label: 'Supported',
      classes: 'border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]',
    };
  }
  if (status === 'limited') {
    return {
      label: 'Limited Support',
      classes: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
    };
  }
  return {
    label: 'Coming Soon',
    classes: 'border-[#262C38] bg-[#11151D] text-[#A0A7B5]',
  };
}

export function PlatformGrid() {
  const [platforms, setPlatforms] = useState<PlatformInfo[]>([]);

  useEffect(() => {
    fetchPlatforms()
      .then(setPlatforms)
      .catch(() => {
        // Fallback only if backend is unreachable
        setPlatforms([]);
      });
  }, []);

  return (
    <section id="platforms" className="py-16 sm:py-20 border-t border-[#262C38]/60 bg-[#11151D]/40">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Supported Platforms
          </h2>
          <p className="mt-3 text-sm sm:text-base text-[#A0A7B5]">
            Honest, transparent capability status for each platform. Clipora only processes publicly accessible content.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {platforms.map((platform) => {
            const Icon = ICON_MAP[platform.id] || Globe;
            const badge = statusStyle(platform.status);
            return (
              <div
                key={platform.id}
                className="rounded-2xl border border-[#262C38] bg-[#171C26] p-5 hover:border-[#363E4F] transition-colors flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#11151D] border border-[#262C38] text-[#7657FF]">
                        <Icon className="h-4 w-4" />
                      </div>
                      <h3 className="font-display text-base font-bold text-white">
                        {platform.name}
                      </h3>
                    </div>
                    <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${badge.classes}`}>
                      {badge.label}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#A0A7B5] leading-relaxed">
                    {platform.description}
                  </p>
                </div>

                {platform.notes && (
                  <p className="mt-3 pt-3 border-t border-[#262C38]/70 text-[11px] text-[#A0A7B5]/80">
                    {platform.notes}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

