import { motion } from 'framer-motion';
import { AlertTriangle, Clock, Film, HardDrive, Music, User } from 'lucide-react';
import type { AnalyzeResponse } from '../types/media';
import { formatBytes, formatDuration } from '../utils/format';

interface VideoPreviewProps {
  analysis: AnalyzeResponse | null;
  isAnalyzing: boolean;
}

export function VideoPreviewSkeleton() {
  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 mb-8">
      <div className="rounded-2xl border border-[#262C38] bg-[#171C26] p-5 sm:p-6 animate-pulse">
        <div className="flex flex-col md:flex-row gap-6">
          <div className="w-full md:w-72 aspect-video rounded-xl bg-[#11151D]" />
          <div className="flex-1 space-y-4">
            <div className="h-5 w-24 rounded-md bg-[#11151D]" />
            <div className="h-7 w-3/4 rounded-md bg-[#11151D]" />
            <div className="flex gap-3">
              <div className="h-4 w-20 rounded bg-[#11151D]" />
              <div className="h-4 w-24 rounded bg-[#11151D]" />
              <div className="h-4 w-20 rounded bg-[#11151D]" />
            </div>
            <div className="h-10 w-full rounded-xl bg-[#11151D] mt-4" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function VideoPreview({ analysis, isAnalyzing }: VideoPreviewProps) {
  if (isAnalyzing) return <VideoPreviewSkeleton />;
  if (!analysis) return null;

  const statusBadge =
    analysis.platform_status === 'supported'
      ? 'border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]'
      : 'border-amber-400/30 bg-amber-400/10 text-amber-300';

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="rounded-2xl border border-[#262C38] bg-[#171C26] p-5 sm:p-6 shadow-xl"
    >
      <div className="flex flex-col md:flex-row gap-6">
        {/* Thumbnail */}
        <div className="relative w-full md:w-80 shrink-0 overflow-hidden rounded-xl border border-[#262C38] bg-[#11151D] aspect-video">
          {analysis.thumbnail ? (
            <img
              src={analysis.thumbnail}
              alt={analysis.title}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[#A0A7B5]">
              <Film className="h-10 w-10 opacity-50" />
            </div>
          )}
          {analysis.duration != null && (
            <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-2 py-0.5 font-mono text-xs font-medium text-white">
              {formatDuration(analysis.duration)}
            </span>
          )}
        </div>

        {/* Metadata */}
        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2.5">
              <span className="rounded-md border border-[#7657FF]/40 bg-[#7657FF]/15 px-2.5 py-0.5 text-xs font-semibold text-[#C4B5FD]">
                {analysis.platform_name}
              </span>
              <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${statusBadge}`}>
                {analysis.platform_status === 'supported' ? 'Supported' : 'Limited Support'}
              </span>
              {analysis.audio_available && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#26D9C3]/30 bg-[#26D9C3]/10 px-2 py-0.5 text-[11px] font-medium text-[#26D9C3]">
                  <Music className="h-3 w-3" />
                  Audio Available
                </span>
              )}
            </div>

            <h2 className="font-display text-lg sm:text-xl font-bold text-white leading-snug line-clamp-2">
              {analysis.title}
            </h2>

            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-[#A0A7B5]">
              {analysis.uploader && (
                <span className="inline-flex items-center gap-1.5">
                  <User className="h-4 w-4 text-[#7657FF]" />
                  {analysis.uploader}
                </span>
              )}
              {analysis.duration != null && (
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-[#26D9C3]" />
                  {formatDuration(analysis.duration)}
                </span>
              )}
              {analysis.estimated_filesize && (
                <span className="inline-flex items-center gap-1.5">
                  <HardDrive className="h-4 w-4 text-[#A0A7B5]" />
                  ~{formatBytes(analysis.estimated_filesize)}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <Film className="h-4 w-4 text-[#A0A7B5]" />
                {analysis.available_formats.map((f) => f.toUpperCase()).join(' / ')}
              </span>
            </div>
          </div>

          {analysis.warnings.length > 0 && (
            <div className="mt-4 space-y-1.5">
              {analysis.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs text-amber-200"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

