import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Download,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Music,
  Scissors,
} from 'lucide-react';
import type { AnalyzeResponse, JobStatusResponse } from '../types/media';
import {
  downloadThumbnailFile,
  pollJobUntilDone,
  startAudioDownload,
  startSubtitleDownload,
  startVideoDownload,
  triggerFileDownload,
} from '../services/api';
import { formatBytes } from '../utils/format';

interface DownloadPanelProps {
  analysis: AnalyzeResponse;
  showTrimmer: boolean;
  onToggleTrimmer: () => void;
  onAddToBatch: (quality: string, format: 'mp4' | 'webm') => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
  onRecordHistory: (entry: {
    title: string;
    platform: string;
    type: 'video' | 'audio' | 'thumbnail' | 'srt';
    qualityOrFormat: string;
    filename: string;
  }) => void;
}

export function DownloadPanel({
  analysis,
  showTrimmer,
  onToggleTrimmer,
  onAddToBatch,
  onNotify,
  onRecordHistory,
}: DownloadPanelProps) {
  const defaultQuality =
    analysis.qualities.length > 0
      ? analysis.qualities[analysis.qualities.length - 1].quality
      : 'best';

  const [selectedQuality, setSelectedQuality] = useState<string>(defaultQuality);
  const [selectedFormat, setSelectedFormat] = useState<'mp4' | 'webm'>(
    analysis.available_formats.includes('mp4') ? 'mp4' : 'webm'
  );
  const [audioFormat, setAudioFormat] = useState<'mp3' | 'wav'>('mp3');
  const [audioBitrate, setAudioBitrate] = useState<'128' | '192' | '320'>('192');
  const [srtWordsPerCue, setSrtWordsPerCue] = useState<1 | 2 | 3>(2);

  const [activeJob, setActiveJob] = useState<JobStatusResponse | null>(null);
  const [busyMode, setBusyMode] = useState<'video' | 'audio' | 'thumb' | 'srt' | null>(null);

  useEffect(() => {
    const q =
      analysis.qualities.length > 0
        ? analysis.qualities[analysis.qualities.length - 1].quality
        : 'best';
    setSelectedQuality(q);
    setSelectedFormat(analysis.available_formats.includes('mp4') ? 'mp4' : 'webm');
    setActiveJob(null);
    setBusyMode(null);
  }, [analysis]);

  const handleVideoDownload = async () => {
    if (busyMode) return;
    setBusyMode('video');
    setActiveJob({
      job_id: '',
      status: 'pending',
      progress: 2,
      message: 'Starting video download...',
    });

    try {
      const startRes = await startVideoDownload(
        analysis.url,
        selectedQuality,
        selectedFormat,
        analysis.title
      );
      if (startRes.direct_url) {
        const directJob: JobStatusResponse = {
          job_id: 'direct',
          status: 'completed',
          progress: 100,
          message: 'Streaming directly to your device...',
          download_url: startRes.direct_url,
          filename: startRes.filename,
        };
        setActiveJob(directJob);
        const savedRel = await triggerFileDownload(startRes.direct_url, startRes.filename);
        setActiveJob({
          ...directJob,
          message: savedRel ? `Saved to ${savedRel}` : 'Download started!',
        });
        onNotify(
          'success',
          savedRel
            ? `Saved to ${savedRel}`
            : `Video ready (${selectedQuality} ${selectedFormat.toUpperCase()}).`
        );
        onRecordHistory({
          title: analysis.title,
          platform: analysis.platform_name,
          type: 'video',
          qualityOrFormat: `${selectedQuality} ${selectedFormat.toUpperCase()}`,
          filename: startRes.filename || `${analysis.title}.${selectedFormat}`,
        });
        return;
      }

      const done = await pollJobUntilDone(startRes.job_id, setActiveJob);
      if (done.download_url) {
        setActiveJob({ ...done, message: 'Saving file to your device...' });
        const savedRel = await triggerFileDownload(done.download_url, done.filename);
        setActiveJob({
          ...done,
          message: savedRel ? `Saved to ${savedRel}` : 'Download complete!',
        });
        onNotify(
          'success',
          savedRel
            ? `Saved to ${savedRel}`
            : `Video ready (${selectedQuality} ${selectedFormat.toUpperCase()}).`
        );
        onRecordHistory({
          title: analysis.title,
          platform: analysis.platform_name,
          type: 'video',
          qualityOrFormat: `${selectedQuality} ${selectedFormat.toUpperCase()}`,
          filename: done.filename || `clipora.${selectedFormat}`,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Video download failed.';
      onNotify('error', msg);
      setActiveJob(null);
    } finally {
      setBusyMode(null);
    }
  };

  const handleAudioDownload = async () => {
    if (busyMode) return;
    setBusyMode('audio');
    setActiveJob({
      job_id: '',
      status: 'pending',
      progress: 2,
      message: 'Starting audio extraction...',
    });

    try {
      const { job_id } = await startAudioDownload(
        analysis.url,
        audioFormat,
        audioBitrate,
        analysis.title
      );
      const done = await pollJobUntilDone(job_id, setActiveJob);
      if (done.download_url) {
        setActiveJob({ ...done, message: 'Saving audio to your device...' });
        const savedRel = await triggerFileDownload(done.download_url, done.filename);
        setActiveJob({
          ...done,
          message: savedRel ? `Saved to ${savedRel}` : 'Audio download complete!',
        });
        onNotify('success', savedRel ? `Saved to ${savedRel}` : `Audio extracted (${audioFormat.toUpperCase()}).`);
        onRecordHistory({
          title: analysis.title,
          platform: analysis.platform_name,
          type: 'audio',
          qualityOrFormat: `${audioFormat.toUpperCase()} ${audioFormat === 'mp3' ? `${audioBitrate}kbps` : ''}`.trim(),
          filename: done.filename || `clipora.${audioFormat}`,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Audio extraction failed.';
      onNotify('error', msg);
      setActiveJob(null);
    } finally {
      setBusyMode(null);
    }
  };

  const handleSubtitleDownload = async () => {
    if (busyMode) return;
    setBusyMode('srt');
    setActiveJob({
      job_id: '',
      status: 'pending',
      progress: 5,
      message: `Preparing ${srtWordsPerCue}-word SRT subtitles...`,
    });

    try {
      const { job_id } = await startSubtitleDownload(
        analysis.url,
        srtWordsPerCue,
        analysis.title
      );
      const done = await pollJobUntilDone(job_id, setActiveJob);
      if (done.download_url) {
        setActiveJob({ ...done, message: 'Saving SRT file to your device...' });
        const savedRel = await triggerFileDownload(done.download_url, done.filename);
        setActiveJob({
          ...done,
          message: savedRel ? `Saved to ${savedRel}` : 'SRT download complete!',
        });
        onNotify(
          'success',
          savedRel
            ? `Saved to ${savedRel}`
            : `SRT ready (${srtWordsPerCue} word${srtWordsPerCue > 1 ? 's' : ''} per cue).`
        );
        onRecordHistory({
          title: analysis.title,
          platform: analysis.platform_name,
          type: 'srt',
          qualityOrFormat: `SRT (${srtWordsPerCue}w)`,
          filename: done.filename || `${analysis.title}_${srtWordsPerCue}w.srt`,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SRT download failed.';
      onNotify('error', msg);
      setActiveJob(null);
    } finally {
      setBusyMode(null);
    }
  };

  const handleThumbnailDownload = async () => {
    if (busyMode) return;
    setBusyMode('thumb');
    try {
      await downloadThumbnailFile(analysis.url, analysis.thumbnail);
      onNotify('success', 'Thumbnail downloaded.');
      onRecordHistory({
        title: analysis.title,
        platform: analysis.platform_name,
        type: 'thumbnail',
        qualityOrFormat: 'Thumbnail',
        filename: 'clipora_thumbnail.jpg',
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Thumbnail download failed.');
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: 0.05 }}
      className="rounded-2xl border border-[#262C38] bg-[#171C26] p-5 sm:p-6 shadow-xl space-y-5"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
        {/* Video Quality */}
        <div className="lg:col-span-4 space-y-1.5">
          <label className="block text-xs font-medium uppercase tracking-wider text-[#A0A7B5]">
            Video Quality
          </label>
          <select
            value={selectedQuality}
            onChange={(e) => setSelectedQuality(e.target.value)}
            disabled={!!busyMode}
            className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2.5 text-sm text-white focus:border-[#7657FF] focus:outline-none"
          >
            {analysis.qualities.length > 0 ? (
              analysis.qualities.map((q) => (
                <option key={q.quality} value={q.quality}>
                  {q.quality}
                  {q.height >= 2160 ? ' (4K)' : q.height >= 1080 ? ' (HD)' : ''}
                  {q.filesize ? ` • ~${formatBytes(q.filesize)}` : ''}
                </option>
              ))
            ) : (
              <option value="best">Best Available Quality</option>
            )}
          </select>
        </div>

        {/* Video Format */}
        <div className="lg:col-span-2 space-y-1.5">
          <label className="block text-xs font-medium uppercase tracking-wider text-[#A0A7B5]">
            Format
          </label>
          <select
            value={selectedFormat}
            onChange={(e) => setSelectedFormat(e.target.value as 'mp4' | 'webm')}
            disabled={!!busyMode}
            className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2.5 text-sm text-white focus:border-[#7657FF] focus:outline-none"
          >
            {analysis.available_formats.map((ext) => (
              <option key={ext} value={ext}>
                {ext.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        {/* Primary Actions */}
        <div className="lg:col-span-6 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleVideoDownload}
            disabled={!!busyMode}
            className="flex flex-1 min-w-[150px] items-center justify-center gap-2 rounded-xl bg-[#7657FF] px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#7657FF]/20 hover:bg-[#6747f5] disabled:opacity-50 transition-all"
          >
            {busyMode === 'video' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>Download Video</span>
          </button>

          <button
            type="button"
            onClick={onToggleTrimmer}
            className={`flex flex-1 min-w-[150px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all ${
              showTrimmer
                ? 'border-[#26D9C3] bg-[#26D9C3]/15 text-[#26D9C3]'
                : 'border-[#262C38] bg-[#11151D] text-white hover:border-[#26D9C3]/60 hover:text-[#26D9C3]'
            }`}
          >
            <Scissors className="h-4 w-4" />
            <span>{showTrimmer ? 'Hide Trimmer' : 'Customize Clip'}</span>
          </button>
        </div>
      </div>

      {/* Audio, Thumbnail & Batch Row */}
      <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-between gap-3 pt-4 border-t border-[#262C38]">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={audioFormat}
            onChange={(e) => setAudioFormat(e.target.value as 'mp3' | 'wav')}
            disabled={!!busyMode || !analysis.audio_available}
            className="rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 text-xs font-medium text-white focus:border-[#7657FF] focus:outline-none"
            aria-label="Audio format"
          >
            <option value="mp3">MP3</option>
            <option value="wav">WAV</option>
          </select>

          {audioFormat === 'mp3' && (
            <select
              value={audioBitrate}
              onChange={(e) => setAudioBitrate(e.target.value as '128' | '192' | '320')}
              disabled={!!busyMode || !analysis.audio_available}
              className="rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 text-xs font-medium text-white focus:border-[#7657FF] focus:outline-none"
              aria-label="Audio bitrate"
            >
              <option value="128">128 kbps</option>
              <option value="192">192 kbps</option>
              <option value="320">320 kbps</option>
            </select>
          )}

          <button
            type="button"
            onClick={handleAudioDownload}
            disabled={!!busyMode || !analysis.audio_available}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#7657FF]/60 disabled:opacity-50 transition-colors"
          >
            {busyMode === 'audio' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#26D9C3]" />
            ) : (
              <Music className="h-3.5 w-3.5 text-[#26D9C3]" />
            )}
            <span>Download Audio</span>
          </button>

          <div className="hidden sm:block h-5 w-px bg-[#262C38] mx-0.5" />

          <select
            value={srtWordsPerCue}
            onChange={(e) => setSrtWordsPerCue(Number(e.target.value) as 1 | 2 | 3)}
            disabled={!!busyMode}
            className="rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 text-xs font-medium text-white focus:border-[#7657FF] focus:outline-none"
            aria-label="Words per SRT subtitle"
          >
            <option value={1}>1 word / line</option>
            <option value={2}>2 words / line</option>
            <option value={3}>3 words / line</option>
          </select>

          <button
            type="button"
            onClick={handleSubtitleDownload}
            disabled={!!busyMode}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#26D9C3]/60 disabled:opacity-50 transition-colors"
          >
            {busyMode === 'srt' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7657FF]" />
            ) : (
              <FileText className="h-3.5 w-3.5 text-[#7657FF]" />
            )}
            <span>Download SRT</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {analysis.thumbnail && (
            <button
              type="button"
              onClick={handleThumbnailDownload}
              disabled={!!busyMode}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2 text-xs font-medium text-[#A0A7B5] hover:border-[#363E4F] hover:text-white transition-colors"
            >
              {busyMode === 'thumb' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
              <span>Download Thumbnail</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onAddToBatch(selectedQuality, selectedFormat)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2 text-xs font-medium text-[#A0A7B5] hover:border-[#7657FF]/50 hover:text-white transition-colors"
          >
            <Layers className="h-3.5 w-3.5 text-[#7657FF]" />
            <span>Add to Queue</span>
          </button>
        </div>
      </div>

      {/* Real Backend Processing Progress */}
      {activeJob && (
        <div className="rounded-xl border border-[#262C38] bg-[#11151D] p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="font-medium text-white truncate">{activeJob.message}</span>
            <div className="flex items-center gap-2.5 shrink-0">
              {activeJob.status === 'completed' && activeJob.download_url && (
                <button
                  type="button"
                  onClick={async () => {
                    const saved = await triggerFileDownload(
                      activeJob.download_url!,
                      activeJob.filename
                    );
                    if (saved) onNotify('success', `Saved to ${saved}`);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#26D9C3]/15 border border-[#26D9C3]/40 px-2.5 py-1 text-[11px] font-semibold text-[#26D9C3] hover:bg-[#26D9C3]/25"
                >
                  <Download className="h-3 w-3" />
                  Save File
                </button>
              )}
              <span className="font-mono text-[#26D9C3]">{Math.round(activeJob.progress)}%</span>
            </div>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#262C38]">
            <motion.div
              className="h-full bg-gradient-to-r from-[#7657FF] to-[#26D9C3]"
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(4, activeJob.progress)}%` }}
              transition={{ duration: 0.25 }}
            />
          </div>
        </div>
      )}
    </motion.div>
  );
}

