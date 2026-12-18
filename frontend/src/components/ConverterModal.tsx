import { useState } from 'react';
import { FileUp, Loader2, RefreshCw, X } from 'lucide-react';
import type { JobStatusResponse } from '../types/media';
import {
  convertVideoFile,
  pollJobUntilDone,
  triggerFileDownload,
} from '../services/api';

interface ConverterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ConverterModal({ isOpen, onClose, onNotify }: ConverterModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [targetFormat, setTargetFormat] = useState<'mp4' | 'webm' | 'mp3' | 'wav'>('mp4');
  const [job, setJob] = useState<JobStatusResponse | null>(null);
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  const handleConvert = async () => {
    if (!file || busy) return;
    setBusy(true);
    setJob({ job_id: '', status: 'pending', progress: 5, message: 'Uploading...' });

    try {
      const { job_id } = await convertVideoFile(file, targetFormat);
      const done = await pollJobUntilDone(job_id, setJob);
      if (done.download_url) {
        triggerFileDownload(done.download_url, done.filename);
        onNotify('success', `Converted to ${targetFormat.toUpperCase()}.`);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Conversion failed.');
      setJob(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-[#262C38] bg-[#171C26] p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <RefreshCw className="h-5 w-5 text-[#7657FF]" />
            <div>
              <h3 className="font-display text-lg font-bold text-white">Video Converter</h3>
              <p className="text-xs text-[#A0A7B5]">Convert local video files with FFmpeg.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-[#A0A7B5] hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#262C38] bg-[#11151D] p-6 text-center cursor-pointer hover:border-[#7657FF]/50 transition-colors">
          <FileUp className="h-7 w-7 text-[#26D9C3]" />
          <span className="text-sm font-medium text-white">
            {file ? file.name : 'Click to select a video file (.mp4, .webm, .mkv, .mov)'}
          </span>
          <input
            type="file"
            accept=".mp4,.webm,.mkv,.mov,.avi,.m4v,.flv"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="hidden"
          />
        </label>

        <div className="flex items-center gap-3">
          <div className="flex-1">
            <label className="block text-xs font-medium text-[#A0A7B5] mb-1">
              Target Format
            </label>
            <select
              value={targetFormat}
              onChange={(e) => setTargetFormat(e.target.value as 'mp4' | 'webm' | 'mp3' | 'wav')}
              className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2.5 text-sm text-white focus:border-[#7657FF] focus:outline-none"
            >
              <option value="mp4">MP4 (H.264 + AAC)</option>
              <option value="webm">WebM (VP9 + Opus)</option>
              <option value="mp3">MP3 (Audio Only)</option>
              <option value="wav">WAV (Lossless Audio)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleConvert}
            disabled={!file || busy}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#7657FF] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#6747f5] disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            <span>Convert</span>
          </button>
        </div>

        {job && (
          <div className="rounded-xl border border-[#262C38] bg-[#11151D] p-3 text-xs space-y-1.5">
            <div className="flex justify-between text-white">
              <span>{job.message}</span>
              <span className="font-mono text-[#26D9C3]">{Math.round(job.progress)}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#262C38] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#7657FF] to-[#26D9C3]"
                style={{ width: `${Math.max(5, job.progress)}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

