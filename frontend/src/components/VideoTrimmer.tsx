import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Download,
  Loader2,
  Pause,
  Play,
  Repeat,
  Scissors,
  Sliders,
} from 'lucide-react';
import type { AnalyzeResponse, JobStatusResponse } from '../types/media';
import {
  pollJobUntilDone,
  startTrimDownload,
  triggerFileDownload,
} from '../services/api';
import { formatDuration, parseTimestamp } from '../utils/format';

interface VideoTrimmerProps {
  analysis: AnalyzeResponse;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
  onRecordHistory: (entry: {
    title: string;
    platform: string;
    type: 'trim';
    qualityOrFormat: string;
    filename: string;
  }) => void;
}

export function VideoTrimmer({
  analysis,
  onNotify,
  onRecordHistory,
}: VideoTrimmerProps) {
  const totalDuration = Math.max(1, Math.floor(analysis.duration || 60));
  const initialEnd = Math.min(totalDuration, Math.max(1, Math.min(30, totalDuration)));

  const [startTime, setStartTime] = useState<number>(0);
  const [endTime, setEndTime] = useState<number>(initialEnd);
  const [startInput, setStartInput] = useState<string>(formatDuration(0));
  const [endInput, setEndInput] = useState<string>(formatDuration(initialEnd));

  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [previewingClip, setPreviewingClip] = useState<boolean>(false);
  const [preciseMode, setPreciseMode] = useState<boolean>(true);
  const [quality, setQuality] = useState<string>(
    analysis.qualities.length > 0
      ? analysis.qualities[analysis.qualities.length - 1].quality
      : 'best'
  );

  const [trimJob, setTrimJob] = useState<JobStatusResponse | null>(null);
  const [isTrimming, setIsTrimming] = useState<boolean>(false);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const dur = Math.max(1, Math.floor(analysis.duration || 60));
    const defEnd = Math.min(dur, Math.max(1, Math.min(30, dur)));
    setStartTime(0);
    setEndTime(defEnd);
    setStartInput(formatDuration(0));
    setEndInput(formatDuration(defEnd));
    setCurrentTime(0);
    setIsPlaying(false);
    setPreviewingClip(false);
    setTrimJob(null);
  }, [analysis]);

  const selectedDuration = Math.max(0, endTime - startTime);

  const updateStart = (val: number) => {
    const clamped = Math.max(0, Math.min(val, endTime - 0.5));
    setStartTime(clamped);
    setStartInput(formatDuration(clamped));
    if (videoRef.current && Math.abs(videoRef.current.currentTime - clamped) > 0.3) {
      videoRef.current.currentTime = clamped;
      setCurrentTime(clamped);
    }
  };

  const updateEnd = (val: number) => {
    const clamped = Math.min(totalDuration, Math.max(val, startTime + 0.5));
    setEndTime(clamped);
    setEndInput(formatDuration(clamped));
  };

  // Pointer dragging for timeline handles
  useEffect(() => {
    if (!draggingHandle) return;

    const handleMove = (e: PointerEvent) => {
      if (!trackRef.current) return;
      const rect = trackRef.current.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const sec = Math.round(ratio * totalDuration * 2) / 2;
      if (draggingHandle === 'start') {
        updateStart(sec);
      } else {
        updateEnd(sec);
      }
    };

    const handleUp = () => setDraggingHandle(null);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [draggingHandle, totalDuration, startTime, endTime]);

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    setCurrentTime(vid.currentTime);
    if (previewingClip && vid.currentTime >= endTime) {
      vid.currentTime = startTime;
      vid.play().catch(() => {});
    }
  };

  const togglePlayPause = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      setPreviewingClip(false);
      vid.play().catch(() => {});
      setIsPlaying(true);
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

  const handlePreviewClip = () => {
    const vid = videoRef.current;
    if (!vid) {
      onNotify('info', 'Direct video stream preview is unavailable for this source, but your trimmed download will still work.');
      return;
    }
    vid.currentTime = startTime;
    setPreviewingClip(true);
    vid.play().catch(() => {});
    setIsPlaying(true);
  };

  const commitStartInput = () => {
    const parsed = parseTimestamp(startInput);
    if (parsed === null || parsed >= endTime || parsed < 0) {
      setStartInput(formatDuration(startTime));
      onNotify('error', 'Invalid start timestamp. Must be earlier than end time.');
      return;
    }
    updateStart(parsed);
  };

  const commitEndInput = () => {
    const parsed = parseTimestamp(endInput);
    if (parsed === null || parsed <= startTime || parsed > totalDuration) {
      setEndInput(formatDuration(endTime));
      onNotify('error', 'Invalid end timestamp. Must be after start time and within video duration.');
      return;
    }
    updateEnd(parsed);
  };

  const handleExportTrim = async () => {
    if (isTrimming) return;

    const parsedStart = parseTimestamp(startInput);
    const parsedEnd = parseTimestamp(endInput);
    const effectiveStart =
      parsedStart !== null && parsedStart >= 0 ? parsedStart : startTime;
    const effectiveEnd =
      parsedEnd !== null && parsedEnd <= totalDuration ? parsedEnd : endTime;

    if (effectiveEnd - effectiveStart < 0.5) {
      onNotify('error', 'Selected clip must be at least 0.5 seconds.');
      return;
    }
    setStartTime(effectiveStart);
    setEndTime(effectiveEnd);

    setIsTrimming(true);
    setTrimJob({
      job_id: '',
      status: 'pending',
      progress: 2,
      message: 'Preparing trim job...',
    });

    try {
      const { job_id } = await startTrimDownload(
        analysis.url,
        effectiveStart,
        effectiveEnd,
        quality,
        preciseMode,
        analysis.title
      );
      const done = await pollJobUntilDone(job_id, setTrimJob);
      if (done.download_url) {
        setTrimJob({ ...done, message: 'Saving trimmed clip to your device...' });
        const savedRel = await triggerFileDownload(done.download_url, done.filename);
        setTrimJob({
          ...done,
          message: savedRel ? `Saved to ${savedRel}` : 'Trimmed clip downloaded!',
        });
        onNotify(
          'success',
          savedRel
            ? `Saved to ${savedRel}`
            : `Trimmed clip (${formatDuration(effectiveStart)} – ${formatDuration(effectiveEnd)}) ready!`
        );
        onRecordHistory({
          title: analysis.title,
          platform: analysis.platform_name,
          type: 'trim',
          qualityOrFormat: `${formatDuration(effectiveStart)}-${formatDuration(effectiveEnd)} (${quality})`,
          filename: done.filename || 'clipora_trimmed.mp4',
        });
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Trimming failed.');
      setTrimJob(null);
    } finally {
      setIsTrimming(false);
    }
  };

  const startPct = (startTime / totalDuration) * 100;
  const endPct = (endTime / totalDuration) * 100;
  const playheadPct = Math.max(0, Math.min(100, (currentTime / totalDuration) * 100));

  const markers = useMemo(() => {
    return [0, 0.25, 0.5, 0.75, 1].map((r) => ({
      pct: r * 100,
      label: formatDuration(Math.round(r * totalDuration)),
    }));
  }, [totalDuration]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="rounded-2xl border border-[#7657FF]/40 bg-[#171C26] p-5 sm:p-6 shadow-2xl space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#7657FF]/15 text-[#7657FF]">
            <Scissors className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-display text-base sm:text-lg font-bold text-white">
              Interactive Video Trimmer
            </h3>
            <p className="text-xs text-[#A0A7B5]">
              Drag handles or enter timestamps to export only the exact moment you want.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="rounded-lg border border-[#262C38] bg-[#11151D] px-2.5 py-1 text-[#A0A7B5]">
            Total: <strong className="text-white">{formatDuration(totalDuration)}</strong>
          </span>
          <span className="rounded-lg border border-[#26D9C3]/40 bg-[#26D9C3]/10 px-2.5 py-1 text-[#26D9C3]">
            Selected: <strong>{formatDuration(selectedDuration)}</strong>
          </span>
        </div>
      </div>

      {/* Video Player */}
      <div className="relative overflow-hidden rounded-xl border border-[#262C38] bg-black aspect-video max-h-[380px] mx-auto">
        {analysis.preview_url ? (
          <video
            ref={videoRef}
            src={analysis.preview_url}
            poster={analysis.thumbnail || undefined}
            onTimeUpdate={handleTimeUpdate}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            controls={false}
            playsInline
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center">
            {analysis.thumbnail && (
              <img
                src={analysis.thumbnail}
                alt={analysis.title}
                className="max-h-48 rounded-lg opacity-60 mb-2"
              />
            )}
            <p className="text-xs sm:text-sm text-[#A0A7B5]">
              Live stream preview is restricted by this platform, but you can still set your exact timestamps below and download the trimmed clip.
            </p>
          </div>
        )}
      </div>

      {/* Interactive Timeline */}
      <div className="space-y-3 select-none">
        <div
          ref={trackRef}
          className="relative h-12 rounded-xl border border-[#262C38] bg-[#11151D] px-2 flex items-center touch-none"
        >
          {/* Base rail */}
          <div className="relative h-2.5 w-full rounded-full bg-[#262C38]">
            {/* Selected region */}
            <div
              className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-[#7657FF] to-[#26D9C3]"
              style={{
                left: `${startPct}%`,
                width: `${Math.max(0.5, endPct - startPct)}%`,
              }}
            />

            {/* Playhead */}
            {analysis.preview_url && (
              <div
                className="absolute -top-2 -bottom-2 w-0.5 bg-white shadow"
                style={{ left: `${playheadPct}%` }}
              />
            )}

            {/* Start Handle */}
            <button
              type="button"
              onPointerDown={() => setDraggingHandle('start')}
              style={{ left: `${startPct}%` }}
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-6 w-4 rounded-md border-2 border-white bg-[#7657FF] shadow-lg cursor-ew-resize hover:scale-110 transition-transform"
              aria-label="Drag start time handle"
              title={`Start: ${formatDuration(startTime)}`}
            />

            {/* End Handle */}
            <button
              type="button"
              onPointerDown={() => setDraggingHandle('end')}
              style={{ left: `${endPct}%` }}
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-6 w-4 rounded-md border-2 border-white bg-[#26D9C3] shadow-lg cursor-ew-resize hover:scale-110 transition-transform"
              aria-label="Drag end time handle"
              title={`End: ${formatDuration(endTime)}`}
            />
          </div>
        </div>

        {/* Timeline Markers */}
        <div className="flex justify-between px-1 font-mono text-[11px] text-[#A0A7B5]">
          {markers.map((m, idx) => (
            <span key={idx}>{m.label}</span>
          ))}
        </div>
      </div>

      {/* Controls & Timestamp Inputs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <div className="space-y-1">
          <label className="block text-xs font-medium text-[#A0A7B5]">Start Time</label>
          <input
            type="text"
            value={startInput}
            onChange={(e) => setStartInput(e.target.value)}
            onBlur={commitStartInput}
            onKeyDown={(e) => e.key === 'Enter' && commitStartInput()}
            className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 font-mono text-sm text-white focus:border-[#7657FF] focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-medium text-[#A0A7B5]">End Time</label>
          <input
            type="text"
            value={endInput}
            onChange={(e) => setEndInput(e.target.value)}
            onBlur={commitEndInput}
            onKeyDown={(e) => e.key === 'Enter' && commitEndInput()}
            className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 font-mono text-sm text-white focus:border-[#26D9C3] focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-medium text-[#A0A7B5]">Clip Quality</label>
          <select
            value={quality}
            onChange={(e) => setQuality(e.target.value)}
            disabled={isTrimming}
            className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 text-sm text-white focus:border-[#7657FF] focus:outline-none"
          >
            {analysis.qualities.length > 0 ? (
              analysis.qualities.map((q) => (
                <option key={q.quality} value={q.quality}>
                  {q.quality}
                </option>
              ))
            ) : (
              <option value="best">Best</option>
            )}
          </select>
        </div>

        <div className="flex gap-2 lg:col-span-2">
          {analysis.preview_url && (
            <>
              <button
                type="button"
                onClick={togglePlayPause}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2 text-xs font-medium text-white hover:border-[#363E4F]"
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={handlePreviewClip}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  previewingClip
                    ? 'border-[#26D9C3] bg-[#26D9C3]/15 text-[#26D9C3]'
                    : 'border-[#262C38] bg-[#11151D] text-white hover:border-[#26D9C3]/50'
                }`}
              >
                <Repeat className="h-3.5 w-3.5" />
                <span>Preview Clip</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleExportTrim}
            disabled={isTrimming}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7657FF] to-[#5B42E8] px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-[#7657FF]/25 hover:opacity-95 disabled:opacity-50"
          >
            {isTrimming ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>Download Clip</span>
          </button>
        </div>
      </div>

      {/* Precision Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#262C38] text-xs text-[#A0A7B5]">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={preciseMode}
            onChange={(e) => setPreciseMode(e.target.checked)}
            className="h-4 w-4 rounded border-[#262C38] bg-[#11151D] accent-[#7657FF]"
          />
          <Sliders className="h-3.5 w-3.5 text-[#7657FF]" />
          <span>
            Exact frame-accurate trim{' '}
            <span className="text-[#A0A7B5]/70">
              (recommended for exact duration; uncheck for fast keyframe-snapped copy)
            </span>
          </span>
        </label>
      </div>

      {trimJob && (
        <div className="rounded-xl border border-[#262C38] bg-[#11151D] p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="font-medium text-white truncate">{trimJob.message}</span>
            <div className="flex items-center gap-2.5 shrink-0">
              {trimJob.status === 'completed' && trimJob.download_url && (
                <button
                  type="button"
                  onClick={async () => {
                    const saved = await triggerFileDownload(
                      trimJob.download_url!,
                      trimJob.filename
                    );
                    if (saved) onNotify('success', `Saved to ${saved}`);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#26D9C3]/15 border border-[#26D9C3]/40 px-2.5 py-1 text-[11px] font-semibold text-[#26D9C3] hover:bg-[#26D9C3]/25"
                >
                  <Download className="h-3 w-3" />
                  Save Clip
                </button>
              )}
              <span className="font-mono text-[#26D9C3]">{Math.round(trimJob.progress)}%</span>
            </div>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#262C38]">
            <motion.div
              className="h-full bg-gradient-to-r from-[#7657FF] to-[#26D9C3]"
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(4, trimJob.progress)}%` }}
              transition={{ duration: 0.25 }}
            />
          </div>
        </div>
      )}
    </motion.div>
  );
}

