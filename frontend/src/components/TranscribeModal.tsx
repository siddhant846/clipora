import { useState } from 'react';
import {
  Download,
  FileText,
  FileUp,
  Link2,
  Loader2,
  X,
} from 'lucide-react';
import type { JobStatusResponse } from '../types/media';
import {
  pollJobUntilDone,
  startTranscribeJob,
  triggerFileDownload,
} from '../services/api';
import { extractFastAudioWav } from '../utils/audioExtract';

interface TranscribeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
  onRecordHistory?: (entry: {
    title: string;
    platform: string;
    type: 'srt';
    qualityOrFormat: string;
    filename: string;
  }) => void;
}

export function TranscribeModal({
  isOpen,
  onClose,
  onNotify,
  onRecordHistory,
}: TranscribeModalProps) {
  const [mode, setMode] = useState<'file' | 'url'>('file');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [wordsPerCue, setWordsPerCue] = useState<1 | 2 | 3>(2);
  const [modelSize, setModelSize] = useState<'tiny' | 'base' | 'small' | 'medium'>('tiny');
  const [language, setLanguage] = useState<string>('auto');
  const [removeSdh, setRemoveSdh] = useState<boolean>(true);
  const [job, setJob] = useState<JobStatusResponse | null>(null);
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  const canSubmit =
    !busy && (mode === 'file' ? Boolean(file) : Boolean(url.trim()));

  const handleTranscribe = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setJob({
      job_id: '',
      status: 'pending',
      progress: 5,
      message: mode === 'file' ? 'Uploading file...' : 'Starting transcription...',
    });

    try {
      let uploadFile: File | undefined = mode === 'file' ? file || undefined : undefined;
      if (uploadFile && uploadFile.size > 1.5 * 1024 * 1024) {
        setJob({
          job_id: '',
          status: 'pending',
          progress: 6,
          message: 'Extracting lightweight audio in browser for faster upload...',
        });
        const prep = await extractFastAudioWav(uploadFile);
        uploadFile = prep.file;
        if (prep.extracted) {
          const fromMb = (prep.originalBytes / (1024 * 1024)).toFixed(1);
          const toMb = (prep.finalBytes / (1024 * 1024)).toFixed(1);
          setJob({
            job_id: '',
            status: 'pending',
            progress: 12,
            message: `Compressed ${fromMb} MB → ${toMb} MB audio. Uploading...`,
          });
        }
      }

      const { job_id } = await startTranscribeJob({
        file: uploadFile,
        url: mode === 'url' ? url.trim() : undefined,
        words_per_cue: wordsPerCue,
        model_size: modelSize,
        language,
        remove_sdh: removeSdh,
      });
      const done = await pollJobUntilDone(job_id, setJob);
      if (done.download_url) {
        setJob({ ...done, message: 'Saving SRT file to your device...' });
        const savedRel = await triggerFileDownload(done.download_url, done.filename);
        setJob({
          ...done,
          message: savedRel ? `Saved to ${savedRel}` : 'SRT file ready & downloaded!',
        });
        onNotify(
          'success',
          savedRel
            ? `Saved to ${savedRel}`
            : `SRT ready (${wordsPerCue} word${wordsPerCue > 1 ? 's' : ''}/line).`
        );
        onRecordHistory?.({
          title: mode === 'file' ? file?.name || 'Local Media' : url.trim(),
          platform: mode === 'file' ? 'Local File' : 'URL Transcribe',
          type: 'srt',
          qualityOrFormat: `SRT (${wordsPerCue}w)`,
          filename: done.filename || `clipora_${wordsPerCue}w.srt`,
        });
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Transcription failed.');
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
            <FileText className="h-5 w-5 text-[#26D9C3]" />
            <div>
              <h3 className="font-display text-lg font-bold text-white">Transcribe to SRT</h3>
              <p className="text-xs text-[#A0A7B5]">
                Upload a local video/audio file or paste a video link to generate an SRT file.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-[#A0A7B5] hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Source mode toggle */}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#262C38] bg-[#11151D] p-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode('file')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
              mode === 'file'
                ? 'bg-[#7657FF] text-white'
                : 'text-[#A0A7B5] hover:text-white'
            }`}
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Upload Local File</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode('url')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
              mode === 'url'
                ? 'bg-[#7657FF] text-white'
                : 'text-[#A0A7B5] hover:text-white'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>Video Link</span>
          </button>
        </div>

        {mode === 'file' ? (
          <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#262C38] bg-[#11151D] p-6 text-center cursor-pointer hover:border-[#26D9C3]/50 transition-colors">
            <FileUp className="h-7 w-7 text-[#26D9C3]" />
            <span className="text-sm font-medium text-white truncate max-w-full">
              {file ? file.name : 'Click to select a video or audio file'}
            </span>
            <span className="text-[11px] text-[#A0A7B5]">
              MP4, WebM, MKV, MOV, AVI, MP3, WAV, M4A, AAC
            </span>
            <input
              type="file"
              accept=".mp4,.webm,.mkv,.mov,.avi,.m4v,.flv,.mp3,.wav,.m4a,.aac,.ogg"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              disabled={busy}
              className="hidden"
            />
          </label>
        ) : (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#A0A7B5]">
              Video URL
            </label>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={busy}
              placeholder="Paste a public video URL..."
              className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2.5 text-sm text-white placeholder-[#A0A7B5]/50 focus:border-[#7657FF] focus:outline-none"
            />
          </div>
        )}

        {/* Language & Accuracy selectors */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#A0A7B5]">
              Spoken Language
            </label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              disabled={busy}
              className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 text-xs text-white focus:border-[#7657FF] focus:outline-none"
            >
              <option value="auto">Auto-detect</option>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="es">Spanish</option>
              <option value="fr">French</option>
              <option value="de">German</option>
              <option value="pt">Portuguese</option>
              <option value="ja">Japanese</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#A0A7B5]">
              Accuracy Model
            </label>
            <select
              value={modelSize}
              onChange={(e) => setModelSize(e.target.value as 'tiny' | 'base' | 'small' | 'medium')}
              disabled={busy}
              className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 text-xs text-white focus:border-[#7657FF] focus:outline-none"
            >
              <option value="tiny">Ultra-Fast (tiny — Fastest)</option>
              <option value="base">Balanced (base)</option>
              <option value="small">High (small — Best Local)</option>
              <option value="medium">Max (medium — Local Only)</option>
            </select>
          </div>
        </div>

        {/* Words per SRT line selector */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[#A0A7B5]">
            Words per Subtitle Line
          </label>
          <div className="grid grid-cols-3 gap-2">
            {([1, 2, 3] as const).map((count) => {
              const selected = wordsPerCue === count;
              return (
                <button
                  key={count}
                  type="button"
                  disabled={busy}
                  onClick={() => setWordsPerCue(count)}
                  className={`rounded-xl border py-2 text-xs font-semibold transition-colors ${
                    selected
                      ? 'border-[#26D9C3] bg-[#26D9C3]/15 text-[#26D9C3]'
                      : 'border-[#262C38] bg-[#11151D] text-[#A0A7B5] hover:text-white'
                  }`}
                >
                  {count} {count === 1 ? 'Word' : 'Words'}
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2.5 text-xs text-[#A0A7B5] cursor-pointer">
          <span>
            Clean up sound tags &amp; speaker markers{' '}
            <span className="text-[#A0A7B5]/70">([music], (applause), &gt;&gt;, smart pause splits)</span>
          </span>
          <input
            type="checkbox"
            checked={removeSdh}
            onChange={(e) => setRemoveSdh(e.target.checked)}
            disabled={busy}
            className="h-4 w-4 shrink-0 accent-[#26D9C3]"
          />
        </label>

        <button
          type="button"
          onClick={handleTranscribe}
          disabled={!canSubmit}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7657FF] to-[#26D9C3] px-5 py-2.5 text-sm font-bold text-white shadow-lg hover:opacity-95 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
          <span>{busy ? 'Transcribing...' : 'Generate & Download SRT'}</span>
        </button>

        {job && (
          <div className="rounded-xl border border-[#262C38] bg-[#11151D] p-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-white">
              <span className="truncate">{job.message}</span>
              <div className="flex items-center gap-2 shrink-0">
                {job.status === 'completed' && job.download_url && (
                  <button
                    type="button"
                    onClick={async () => {
                      const saved = await triggerFileDownload(job.download_url!, job.filename);
                      if (saved) onNotify('success', `Saved to ${saved}`);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#26D9C3]/40 bg-[#26D9C3]/15 px-2 py-0.5 text-[11px] font-semibold text-[#26D9C3] hover:bg-[#26D9C3]/25"
                  >
                    <Download className="h-3 w-3" />
                    Save SRT
                  </button>
                )}
                <span className="font-mono text-[#26D9C3]">{Math.round(job.progress)}%</span>
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#262C38] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#7657FF] to-[#26D9C3] transition-all"
                style={{ width: `${Math.max(5, job.progress)}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

