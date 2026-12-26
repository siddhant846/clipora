import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  FileUp,
  Image as ImageIcon,
  Info,
  KeyRound,
  Loader2,
  Pause,
  Play,
  Repeat,
  ScanFace,
  SlidersHorizontal,
  Sparkles,
  Square,
  Type,
  Wand2,
} from 'lucide-react';
import type { JobStatusResponse } from '../../types/media';
import {
  type AIAnalyzeResult,
  type AIClipSuggestion,
  type FaceTrackResult,
  exportShortCover,
  generateViralShort,
  pollAIAnalysisUntilDone,
  pollJobUntilDone,
  startAIStudioAnalysis,
  trackFaceInClip,
  triggerFileDownload,
} from '../../services/api';
import { formatDuration, parseTimestamp } from '../../utils/format';
import { buildSrtFromWords, saveSrtFile } from '../../utils/srt';

interface AIStudioSectionProps {
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AIStudioSection({ onNotify }: AIStudioSectionProps) {
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisJob, setAnalysisJob] = useState<JobStatusResponse | null>(null);
  const [result, setResult] = useState<AIAnalyzeResult | null>(null);

  // AutoClip-inspired clip selection & optional BYOK LLM settings
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [minClipSec, setMinClipSec] = useState(15);
  const [maxClipSec, setMaxClipSec] = useState(55);
  const [minScore, setMinScore] = useState(0);
  const [maxClips, setMaxClips] = useState(12);
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmBaseUrl, setLlmBaseUrl] = useState('https://api.openai.com/v1');
  const [llmModel, setLlmModel] = useState('gpt-4o-mini');

  const [selectedClip, setSelectedClip] = useState<AIClipSuggestion | null>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);

  // Editable clip parameters
  const [startInput, setStartInput] = useState('00:00');
  const [endInput, setEndInput] = useState('00:30');
  const [editableTranscript, setEditableTranscript] = useState('');
  const [editableHookTitle, setEditableHookTitle] = useState('');
  const [layout, setLayout] = useState<'auto_reframe' | 'split_blur' | 'pip_speaker'>('auto_reframe');

  // Pro FFmpeg mastering options
  const [audioMastering, setAudioMastering] = useState(true);
  const [hookBannerEnabled, setHookBannerEnabled] = useState(false);
  const [exportingCover, setExportingCover] = useState(false);

  // AI Captions styling
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<
    'ae_impact' | 'ae_smooth' | 'ae_creator' | 'bold_pop' | 'clean_minimal' | 'neon_glow' | 'boxed'
  >('ae_impact');
  const [animationMode, setAnimationMode] = useState<'impact' | 'smooth'>('impact');
  const [emphasizeKeywords, setEmphasizeKeywords] = useState(true);
  const [fontFamily, setFontFamily] = useState('Arial');
  const [primaryColor, setPrimaryColor] = useState('#FFFFFF');
  const [highlightColor, setHighlightColor] = useState('#26D9C3');
  const [position, setPosition] = useState<'bottom' | 'center' | 'top'>('bottom');
  const [srtWordsPerCue, setSrtWordsPerCue] = useState<1 | 2 | 3>(2);

  const [exportJob, setExportJob] = useState<JobStatusResponse | null>(null);
  const [exporting, setExporting] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  const [faceTrackingEnabled, setFaceTrackingEnabled] = useState(true);
  const [manualFocusX, setManualFocusX] = useState(0.5);
  const [faceTrack, setFaceTrack] = useState<FaceTrackResult | null>(null);
  const [trackingFace, setTrackingFace] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const runFaceTrack = async (sessionId: string, s: number, e: number) => {
    setTrackingFace(true);
    try {
      const res = await trackFaceInClip(sessionId, s, e);
      setFaceTrack(res);
    } catch {
      setFaceTrack(null);
    } finally {
      setTrackingFace(false);
    }
  };

  const selectClip = (clip: AIClipSuggestion) => {
    setSelectedClip(clip);
    setStartInput(formatDuration(clip.start_time));
    setEndInput(formatDuration(clip.end_time));
    setEditableTranscript(clip.transcript);
    setEditableHookTitle(clip.hook_title || clip.title);
    setCurrentTime(clip.start_time);
    setFaceTrack(null);
    if (videoRef.current) {
      videoRef.current.currentTime = clip.start_time;
    }
    if (result?.session_id && faceTrackingEnabled) {
      runFaceTrack(result.session_id, clip.start_time, clip.end_time);
    }
  };

  useEffect(() => {
    if (result && result.clips.length > 0 && !selectedClip) {
      selectClip(result.clips[0]);
    }
  }, [result]);

  const handleAnalyze = async () => {
    if (analyzing || (!url.trim() && !file)) return;
    setAnalyzing(true);
    setResult(null);
    setSelectedClip(null);
    setCheckedIds([]);
    setAnalysisJob({
      job_id: '',
      status: 'pending',
      progress: 5,
      message: 'Starting AI Clip Finder...',
    });

    try {
      const { job_id } = await startAIStudioAnalysis({
        url: file ? undefined : url.trim(),
        file: file || undefined,
        min_clip_sec: minClipSec,
        max_clip_sec: maxClipSec,
        min_score: minScore,
        max_clips: maxClips,
        llm_api_key: llmApiKey || undefined,
        llm_base_url: llmBaseUrl || undefined,
        llm_model: llmModel || undefined,
      });
      const data = await pollAIAnalysisUntilDone(job_id, setAnalysisJob);
      setResult(data);
      if (data.clips.length > 0) {
        selectClip(data.clips[0]);
      }
      onNotify('success', `AI Studio found ${data.clips.length} clip highlights!`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'AI analysis failed.');
      setAnalysisJob(null);
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const vid = videoRef.current;
      if (vid) {
        setCurrentTime(vid.currentTime);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const activeCaptionWords = useMemo(() => {
    if (!selectedClip || !captionsEnabled) return [];
    const s = parseTimestamp(startInput) ?? selectedClip.start_time;
    const e = parseTimestamp(endInput) ?? selectedClip.end_time;

    let wordsPool = selectedClip.words;
    if (
      editableTranscript.trim() &&
      editableTranscript.trim() !== selectedClip.transcript.trim()
    ) {
      const tokens = editableTranscript.trim().split(/\s+/).filter(Boolean);
      const dur = Math.max(0.5, e - s);
      const step = dur / Math.max(1, tokens.length);
      wordsPool = tokens.map((word, idx) => ({
        word,
        start: s + idx * step,
        end: s + (idx + 1) * step,
      }));
    } else {
      wordsPool = wordsPool.filter((w) => w.end >= s && w.start <= e);
    }

    if (wordsPool.length === 0) return [];

    const isUppercase =
      captionStyle === 'ae_impact' || captionStyle === 'bold_pop' || captionStyle === 'ae_creator';
    const chunkSize = isUppercase ? 3 : 4;
    const chunks: typeof wordsPool[] = [];
    for (let i = 0; i < wordsPool.length; i += chunkSize) {
      chunks.push(wordsPool.slice(i, i + chunkSize));
    }

    const t = currentTime || s;
    let chosenChunk = chunks.find(
      (ch) => t >= ch[0].start - 0.15 && t <= ch[ch.length - 1].end + 0.25
    );
    if (!chosenChunk) {
      chosenChunk = chunks[0];
    }

    const IMPORTANT = new Set([
      'why', 'how', 'what', 'secret', 'truth', 'never', 'always', 'stop', 'watch',
      'best', 'worst', 'free', 'fast', 'easy', 'hard', 'mistake', 'million', 'billion',
      'money', 'success', 'actually', 'literally', 'crazy', 'insane', 'important',
    ]);

    return chosenChunk.map((w, idx) => {
      const clean = w.word.replace(/[^a-zA-Z0-9%$]/g, '').toLowerCase();
      const isImportant =
        emphasizeKeywords &&
        (/\d/.test(clean) || w.word.includes('%') || w.word.includes('$') || IMPORTANT.has(clean));
      return {
        key: `${chosenChunk![0].start}-${idx}-${w.word}`,
        text: isUppercase ? w.word.toUpperCase() : w.word,
        isImportant,
        isActive:
          t >= w.start - 0.05 &&
          (idx < chosenChunk.length - 1 ? t < chosenChunk[idx + 1].start : t <= w.end + 0.2),
      };
    });
  }, [
    selectedClip,
    captionsEnabled,
    startInput,
    endInput,
    editableTranscript,
    captionStyle,
    emphasizeKeywords,
    currentTime,
  ]);

  const previewSelectedClip = () => {
    const vid = videoRef.current;
    if (!vid || !selectedClip) return;
    const s = parseTimestamp(startInput) ?? selectedClip.start_time;
    vid.currentTime = s;
    setCurrentTime(s);
    vid.play().catch(() => {});
    setIsPlaying(true);
  };

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid || !selectedClip) return;
    const s = parseTimestamp(startInput) ?? selectedClip.start_time;
    const e = parseTimestamp(endInput) ?? selectedClip.end_time;
    setCurrentTime(vid.currentTime);
    if (vid.currentTime >= e) {
      vid.currentTime = s;
      setCurrentTime(s);
    }
  };

  const activeFocusX = useMemo(() => {
    if (!faceTrackingEnabled) return manualFocusX;
    if (!faceTrack || faceTrack.keyframes.length === 0) return 0.5;
    const s = parseTimestamp(startInput) ?? selectedClip?.start_time ?? 0;
    const relT = Math.max(0, (currentTime || s) - s);
    const kfs = faceTrack.keyframes;
    if (kfs.length === 1 || relT <= kfs[0].t) return kfs[0].x;
    for (let i = 0; i < kfs.length - 1; i++) {
      if (relT >= kfs[i].t && relT <= kfs[i + 1].t) {
        const dt = Math.max(0.01, kfs[i + 1].t - kfs[i].t);
        const ratio = (relT - kfs[i].t) / dt;
        return kfs[i].x + ratio * (kfs[i + 1].x - kfs[i].x);
      }
    }
    return kfs[kfs.length - 1].x;
  }, [faceTrackingEnabled, manualFocusX, faceTrack, currentTime, startInput, selectedClip]);

  const handleDownloadClipSrt = async () => {
    if (!selectedClip) return;
    const s = parseTimestamp(startInput) ?? selectedClip.start_time;
    const e = parseTimestamp(endInput) ?? selectedClip.end_time;

    let wordsPool = selectedClip.words;
    if (
      editableTranscript.trim() &&
      editableTranscript.trim() !== selectedClip.transcript.trim()
    ) {
      const tokens = editableTranscript.trim().split(/\s+/).filter(Boolean);
      const dur = Math.max(0.5, e - s);
      const step = dur / Math.max(1, tokens.length);
      wordsPool = tokens.map((word, idx) => ({
        word,
        start: s + idx * step,
        end: s + (idx + 1) * step,
      }));
    } else {
      wordsPool = wordsPool.filter((w) => w.end >= s && w.start <= e);
    }

    if (wordsPool.length === 0) {
      onNotify('error', 'No caption words available for this clip.');
      return;
    }

    const srt = buildSrtFromWords(wordsPool, srtWordsPerCue, s);
    const safeStem = selectedClip.title.replace(/[^A-Za-z0-9._ -]+/g, ' ').trim().slice(0, 60) || 'clipora_clip';
    const filename = `${safeStem}_${srtWordsPerCue}w.srt`;
    const savedRel = await saveSrtFile(srt, filename);
    onNotify(
      'success',
      savedRel ? `Saved to ${savedRel}` : `Downloaded SRT (${srtWordsPerCue} word${srtWordsPerCue > 1 ? 's' : ''}/cue)`
    );
  };

  const handleExportSingle = async () => {
    if (!result || !selectedClip || exporting) return;
    const s = parseTimestamp(startInput) ?? selectedClip.start_time;
    const e = parseTimestamp(endInput) ?? selectedClip.end_time;
    if (e - s < 1) {
      onNotify('error', 'Clip must be at least 1 second long.');
      return;
    }
    setExporting(true);
    setExportJob({
      job_id: '',
      status: 'pending',
      progress: 5,
      message: 'Starting Viral Short export...',
    });

    try {
      const { job_id } = await generateViralShort({
        session_id: result.session_id,
        start_time: s,
        end_time: e,
        layout,
        captions_enabled: captionsEnabled,
        caption_style: captionStyle,
        animation_mode: animationMode,
        emphasize_keywords: emphasizeKeywords,
        font_family: fontFamily,
        primary_color: primaryColor,
        highlight_color: highlightColor,
        position,
        words: selectedClip.words,
        transcript: editableTranscript,
        clip_title: editableHookTitle || selectedClip.title,
        face_tracking_enabled: faceTrackingEnabled,
        manual_focus_x: faceTrackingEnabled ? null : manualFocusX,
        face_keyframes: faceTrackingEnabled && faceTrack ? faceTrack.keyframes : null,
        audio_mastering: audioMastering,
        hook_banner_enabled: hookBannerEnabled,
        hook_banner_text: editableHookTitle || selectedClip.title,
      });
      const done = await pollJobUntilDone(job_id, setExportJob);
      if (done.download_url) {
        triggerFileDownload(done.download_url, done.filename);
        onNotify('success', done.saved_path ? `Short saved to ${done.saved_path}` : 'Viral Short downloaded!');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Short export failed.');
      setExportJob(null);
    } finally {
      setExporting(false);
    }
  };

  const handleBatchExport = async () => {
    if (!result || checkedIds.length === 0 || exporting) return;
    setExporting(true);
    const targets = result.clips.filter((c) => checkedIds.includes(c.id));

    for (let i = 0; i < targets.length; i++) {
      const clip = targets[i];
      setExportJob({
        job_id: '',
        status: 'processing',
        progress: 10,
        message: `Rendering Short ${i + 1} of ${targets.length}: ${clip.title}`,
      });
      try {
        const { job_id } = await generateViralShort({
          session_id: result.session_id,
          start_time: clip.start_time,
          end_time: clip.end_time,
          layout,
          captions_enabled: captionsEnabled,
          caption_style: captionStyle,
          animation_mode: animationMode,
          emphasize_keywords: emphasizeKeywords,
          font_family: fontFamily,
          primary_color: primaryColor,
          highlight_color: highlightColor,
          position,
          words: clip.words,
          transcript: clip.transcript,
          clip_title: clip.hook_title || clip.title,
          audio_mastering: audioMastering,
          hook_banner_enabled: hookBannerEnabled,
          hook_banner_text: clip.hook_title || clip.title,
        });
        const done = await pollJobUntilDone(job_id, (st) => {
          setExportJob({ ...st, message: `[${i + 1}/${targets.length}] ${st.message}` });
        });
        if (done.download_url) {
          triggerFileDownload(done.download_url, done.filename);
        }
      } catch (err) {
        onNotify('error', `Failed on "${clip.title}": ${err instanceof Error ? err.message : 'Error'}`);
      }
    }
    setExporting(false);
    onNotify('success', `Finished exporting ${targets.length} Shorts!`);
  };

  const handleExportCover = async () => {
    if (!result || !selectedClip || exportingCover) return;
    const s = parseTimestamp(startInput) ?? selectedClip.start_time;
    const e = parseTimestamp(endInput) ?? selectedClip.end_time;
    setExportingCover(true);
    try {
      const savedRel = await exportShortCover({
        session_id: result.session_id,
        start_time: s,
        end_time: e,
        focus_x: activeFocusX,
        clip_title: editableHookTitle || selectedClip.title,
      });
      onNotify(
        'success',
        savedRel ? `Cover saved to ${savedRel}` : '9:16 Cover image downloaded!'
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Cover export failed.');
    } finally {
      setExportingCover(false);
    }
  };

  const handleCopyPostKit = async () => {
    if (!selectedClip) return;
    const title = editableHookTitle || selectedClip.title;
    const desc = selectedClip.description || (selectedClip.hashtags?.join(' ') ?? '');
    const copyText = `${title}\n\n${desc}`.trim();
    try {
      await navigator.clipboard.writeText(copyText);
      onNotify('success', 'Copied title, caption & hashtags!');
    } catch {
      onNotify('error', 'Could not access clipboard.');
    }
  };

  return (
    <section id="ai-studio" className="py-16 sm:py-20 border-t border-[#262C38]/80 bg-[#0E1219]">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#7657FF]/40 bg-[#7657FF]/10 px-3 py-1 text-xs font-semibold text-[#C4B5FD] mb-3">
              <Sparkles className="h-3.5 w-3.5 text-[#26D9C3]" />
              AI Studio • Whisper + OpenCV + FFmpeg
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Turn Long Videos Into Viral 9:16 Shorts
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-[#A0A7B5]">
              Find high-engagement moments automatically, reframe to vertical 9:16 with speaker tracking, and burn in animated word-highlighted AI captions.
            </p>
          </div>
        </div>

        {/* Input Panel */}
        <div className="rounded-2xl border border-[#262C38] bg-[#171C26] p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
            <input
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (e.target.value) setFile(null);
              }}
              placeholder="Paste a public video URL for AI Clip Finder..."
              className="lg:col-span-6 rounded-xl border border-[#262C38] bg-[#11151D] px-4 py-3 text-sm text-white placeholder-[#A0A7B5]/60 focus:border-[#7657FF] focus:outline-none"
            />

            <label className="lg:col-span-3 flex items-center justify-center gap-2 rounded-xl border border-dashed border-[#262C38] bg-[#11151D] px-3 py-3 text-xs font-medium text-[#A0A7B5] hover:border-[#26D9C3]/50 hover:text-white cursor-pointer truncate">
              <FileUp className="h-4 w-4 shrink-0 text-[#26D9C3]" />
              <span className="truncate">{file ? file.name : 'Or upload local video'}</span>
              <input
                type="file"
                accept=".mp4,.webm,.mkv,.mov,.m4v"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setFile(f);
                  if (f) setUrl('');
                }}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={handleAnalyze}
              disabled={analyzing || (!url.trim() && !file)}
              className="lg:col-span-3 flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7657FF] to-[#5B42E8] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-[#7657FF]/25 hover:opacity-95 disabled:opacity-50"
            >
              {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              <span>{analyzing ? 'Analyzing...' : 'Find AI Clips'}</span>
            </button>
          </div>

          {/* AutoClip-style clip controls & optional BYOK AI key */}
          <div className="rounded-xl border border-[#262C38] bg-[#11151D] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-[#A0A7B5] hover:text-white transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#26D9C3]" />
                Clip Length ({minClipSec}s–{maxClipSec}s) • Min Score ({minScore}/100) • Optional AI Key (BYOK)
              </span>
              {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {showAdvanced && (
              <div className="border-t border-[#262C38] p-4 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#A0A7B5] mb-1">Min Clip (sec)</label>
                    <input
                      type="number"
                      min={5}
                      max={90}
                      value={minClipSec}
                      onChange={(e) => setMinClipSec(Math.max(5, Math.min(90, Number(e.target.value) || 15)))}
                      className="w-full rounded-lg border border-[#262C38] bg-[#171C26] px-2.5 py-1.5 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#A0A7B5] mb-1">Max Clip (sec)</label>
                    <input
                      type="number"
                      min={15}
                      max={120}
                      value={maxClipSec}
                      onChange={(e) => setMaxClipSec(Math.max(15, Math.min(120, Number(e.target.value) || 55)))}
                      className="w-full rounded-lg border border-[#262C38] bg-[#171C26] px-2.5 py-1.5 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#A0A7B5] mb-1">
                      Min Score: <span className="text-[#26D9C3] font-mono">{minScore}</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={90}
                      step={5}
                      value={minScore}
                      onChange={(e) => setMinScore(Number(e.target.value))}
                      className="w-full accent-[#26D9C3] mt-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#A0A7B5] mb-1">Max Clips</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={maxClips}
                      onChange={(e) => setMaxClips(Math.max(1, Math.min(20, Number(e.target.value) || 12)))}
                      className="w-full rounded-lg border border-[#262C38] bg-[#171C26] px-2.5 py-1.5 font-mono text-xs text-white"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-[#262C38]/80 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                    <KeyRound className="h-3.5 w-3.5 text-[#7657FF]" />
                    Optional AI Scoring & Hook Writer (Bring Your Own Key)
                  </div>
                  <p className="text-[11px] text-[#A0A7B5]">
                    Leave blank to use Clipora&apos;s free local scoring engine. Or add any OpenAI-compatible key (OpenAI, Gemini OpenAI endpoint, Groq, OpenRouter, or local Ollama) for AI-written hook titles & hashtags.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="password"
                      value={llmApiKey}
                      onChange={(e) => setLlmApiKey(e.target.value)}
                      placeholder="API Key (optional, never stored)"
                      className="rounded-lg border border-[#262C38] bg-[#171C26] px-3 py-1.5 text-xs text-white placeholder-[#A0A7B5]/50"
                    />
                    <input
                      type="text"
                      value={llmBaseUrl}
                      onChange={(e) => setLlmBaseUrl(e.target.value)}
                      placeholder="Base URL (e.g. https://api.openai.com/v1)"
                      className="rounded-lg border border-[#262C38] bg-[#171C26] px-3 py-1.5 text-xs text-white placeholder-[#A0A7B5]/50"
                    />
                    <input
                      type="text"
                      value={llmModel}
                      onChange={(e) => setLlmModel(e.target.value)}
                      placeholder="Model (e.g. gpt-4o-mini)"
                      className="rounded-lg border border-[#262C38] bg-[#171C26] px-3 py-1.5 text-xs text-white placeholder-[#A0A7B5]/50"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {analysisJob && analyzing && (
            <div className="rounded-xl border border-[#262C38] bg-[#11151D] p-3.5 space-y-2">
              <div className="flex justify-between text-xs text-white">
                <span>{analysisJob.message}</span>
                <span className="font-mono text-[#26D9C3]">{Math.round(analysisJob.progress)}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#262C38] overflow-hidden">
                <motion.div
                  className="h-full bg-gradient-to-r from-[#7657FF] to-[#26D9C3]"
                  animate={{ width: `${Math.max(5, analysisJob.progress)}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 text-[11px] text-[#A0A7B5]">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#26D9C3]" />
            <span>
              Only process videos you own or have permission to use. AI engagement scores are predictions based on speech pacing, hook cues, and audio energy—not actual view counts or guaranteed virality.
            </span>
          </div>
        </div>

        {/* Results: Clip Finder + Shorts & Captions Editor */}
        {result && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Suggested Clips */}
            <div className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-white">
                  Suggested Clips ({result.clips.length})
                </h3>
                {checkedIds.length > 0 && (
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={handleBatchExport}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#26D9C3] px-3 py-1.5 text-xs font-bold text-[#0B0D12] hover:opacity-90 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export {checkedIds.length} Selected
                  </button>
                )}
              </div>

              <div className="space-y-2.5 max-h-[620px] overflow-y-auto pr-1">
                {result.clips.map((clip) => {
                  const isActive = selectedClip?.id === clip.id;
                  const isChecked = checkedIds.includes(clip.id);
                  return (
                    <div
                      key={clip.id}
                      onClick={() => selectClip(clip)}
                      className={`cursor-pointer rounded-xl border p-4 transition-all ${
                        isActive
                          ? 'border-[#7657FF] bg-[#7657FF]/10'
                          : 'border-[#262C38] bg-[#171C26] hover:border-[#363E4F]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleCheck(clip.id);
                            }}
                            className="mt-0.5 text-[#A0A7B5] hover:text-white"
                            aria-label="Select clip for batch export"
                          >
                            {isChecked ? (
                              <CheckSquare className="h-4 w-4 text-[#26D9C3]" />
                            ) : (
                              <Square className="h-4 w-4" />
                            )}
                          </button>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white line-clamp-1">
                              {clip.title}
                            </p>
                            <p className="text-xs text-[#A0A7B5] mt-0.5 font-mono">
                              {formatDuration(clip.start_time)} – {formatDuration(clip.end_time)} ({Math.round(clip.duration)}s)
                            </p>
                          </div>
                        </div>

                        <span className="shrink-0 rounded-lg bg-[#26D9C3]/15 border border-[#26D9C3]/30 px-2 py-0.5 font-mono text-xs font-bold text-[#26D9C3]">
                          {clip.engagement_score}/100
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded-md bg-[#11151D] border border-[#262C38] px-2 py-0.5 text-[#C4B5FD]">
                          {clip.category}
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium border ${
                            clip.score_source === 'byok_llm'
                              ? 'bg-[#7657FF]/15 border-[#7657FF]/40 text-[#C4B5FD]'
                              : 'bg-[#11151D] border-[#262C38] text-[#A0A7B5]'
                          }`}
                        >
                          {clip.score_source === 'byok_llm' ? 'AI LLM' : 'Local Score'}
                        </span>
                        <span className="text-[#A0A7B5] truncate">{clip.reason}</span>
                      </div>

                      {clip.score_breakdown && (
                        <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-[10px]">
                          {(
                            [
                              ['Hook', clip.score_breakdown.hook],
                              ['Pace', clip.score_breakdown.pacing],
                              ['Energy', clip.score_breakdown.energy],
                              ['Fit', clip.score_breakdown.completeness],
                            ] as const
                          ).map(([label, val]) => (
                            <div key={label} className="space-y-0.5">
                              <div className="flex justify-between text-[#A0A7B5]">
                                <span>{label}</span>
                                <span className="font-mono text-white/80">{val}</span>
                              </div>
                              <div className="h-1 rounded-full bg-[#262C38] overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-[#7657FF] to-[#26D9C3]"
                                  style={{ width: `${Math.max(10, Math.min(100, val))}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right: 9:16 Shorts Generator & AI Captions */}
            {selectedClip && (
              <div className="lg:col-span-7 rounded-2xl border border-[#262C38] bg-[#171C26] p-5 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                  {/* 9:16 Preview */}
                  <div className="md:col-span-5 flex flex-col items-center gap-3">
                    <div className="relative w-full max-w-[230px] aspect-[9/16] overflow-hidden rounded-2xl border border-[#262C38] bg-black shadow-2xl">
                      <video
                        ref={videoRef}
                        src={result.source_preview_url}
                        onTimeUpdate={handleTimeUpdate}
                        onPlay={() => setIsPlaying(true)}
                        onPause={() => setIsPlaying(false)}
                        playsInline
                        style={
                          layout === 'auto_reframe'
                            ? { objectPosition: `${(activeFocusX * 100).toFixed(1)}% 50%` }
                            : undefined
                        }
                        className={`h-full w-full transition-[object-position] duration-150 ${
                          layout === 'split_blur' ? 'object-contain' : 'object-cover'
                        }`}
                      />
                      {faceTrackingEnabled && layout === 'auto_reframe' && (
                        <div className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-medium text-[#26D9C3] backdrop-blur-sm">
                          <ScanFace className="h-3 w-3" />
                          <span>{trackingFace ? 'Tracking...' : 'Face Tracked'}</span>
                        </div>
                      )}
                      {hookBannerEnabled && (editableHookTitle || selectedClip.title) && (
                        <div className="pointer-events-none absolute inset-x-3 top-9 flex justify-center">
                          <span className="rounded-lg bg-black/75 px-2.5 py-1 text-center text-[11px] font-bold leading-snug text-white shadow-lg backdrop-blur-sm line-clamp-2">
                            {editableHookTitle || selectedClip.title}
                          </span>
                        </div>
                      )}
                      {captionsEnabled && activeCaptionWords.length > 0 && (
                        <div
                          className={`pointer-events-none absolute inset-x-3 text-center px-2.5 py-1.5 rounded-lg transition-all ${
                            position === 'top'
                              ? 'top-6'
                              : position === 'center'
                              ? 'top-1/2 -translate-y-1/2'
                              : 'bottom-8'
                          } ${captionStyle === 'boxed' ? 'bg-black/80 backdrop-blur-sm' : ''}`}
                          style={{ fontFamily, color: primaryColor }}
                        >
                          <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 leading-tight">
                            {activeCaptionWords.map((w) => (
                              <motion.span
                                key={w.key}
                                initial={
                                  animationMode === 'impact'
                                    ? { scale: 0.78, y: 4, opacity: 0.7 }
                                    : { scale: 0.94, y: 6, opacity: 0 }
                                }
                                animate={{
                                  scale: w.isActive
                                    ? animationMode === 'impact'
                                      ? w.isImportant
                                        ? 1.22
                                        : 1.15
                                      : 1.07
                                    : 1,
                                  y: 0,
                                  opacity: 1,
                                }}
                                transition={
                                  animationMode === 'impact'
                                    ? { type: 'spring', stiffness: 520, damping: 22 }
                                    : { duration: 0.16, ease: 'easeOut' }
                                }
                                className={`inline-block ${
                                  captionStyle === 'ae_impact' || captionStyle === 'bold_pop' || captionStyle === 'ae_creator'
                                    ? 'text-sm font-black tracking-wide'
                                    : 'text-xs font-bold'
                                } ${w.isImportant && captionStyle === 'ae_creator' ? 'italic' : ''}`}
                                style={{
                                  color:
                                    w.isActive || (w.isImportant && captionStyle === 'ae_creator')
                                      ? highlightColor
                                      : primaryColor,
                                  textShadow:
                                    captionStyle === 'neon_glow' || captionStyle === 'ae_smooth'
                                      ? `0 0 12px ${highlightColor}, 0 2px 6px rgba(0,0,0,0.95)`
                                      : '0 2px 5px rgba(0,0,0,0.98), 0 0 2px rgba(0,0,0,1)',
                                }}
                              >
                                {w.text}
                              </motion.span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const vid = videoRef.current;
                          if (!vid) return;
                          if (vid.paused) vid.play().catch(() => {});
                          else vid.pause();
                        }}
                        className="rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 text-xs text-white"
                      >
                        {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={previewSelectedClip}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 text-xs font-medium text-white hover:border-[#26D9C3]/60"
                      >
                        <Repeat className="h-3.5 w-3.5 text-[#26D9C3]" />
                        Preview Clip
                      </button>
                    </div>
                  </div>

                  {/* Controls */}
                  <div className="md:col-span-7 space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-[#A0A7B5] mb-1">Start</label>
                        <input
                          type="text"
                          value={startInput}
                          onChange={(e) => setStartInput(e.target.value)}
                          className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 font-mono text-xs text-white focus:border-[#7657FF] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#A0A7B5] mb-1">End</label>
                        <input
                          type="text"
                          value={endInput}
                          onChange={(e) => setEndInput(e.target.value)}
                          className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 font-mono text-xs text-white focus:border-[#26D9C3] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs text-[#A0A7B5] mb-1">
                        9:16 Video Layout (OpenCV Tracked)
                      </label>
                      <select
                        value={layout}
                        onChange={(e) => setLayout(e.target.value as typeof layout)}
                        className="w-full rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2 text-xs text-white focus:border-[#7657FF] focus:outline-none"
                      >
                        <option value="auto_reframe">Auto Reframe (Speaker-Tracked 9:16)</option>
                        <option value="split_blur">Centered + Blurred Background</option>
                        <option value="pip_speaker">Split Screen (Content + Speaker)</option>
                      </select>
                    </div>

                    <div className="rounded-xl border border-[#262C38] bg-[#11151D] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                          <ScanFace className="h-3.5 w-3.5 text-[#26D9C3]" />
                          Face Tracking (OpenCV)
                        </span>
                        <div className="flex items-center gap-2">
                          {faceTrackingEnabled && (
                            <button
                              type="button"
                              disabled={trackingFace}
                              onClick={() => {
                                const s = parseTimestamp(startInput) ?? selectedClip.start_time;
                                const e = parseTimestamp(endInput) ?? selectedClip.end_time;
                                runFaceTrack(result.session_id, s, e);
                              }}
                              className="rounded-md border border-[#262C38] bg-[#171C26] px-2 py-0.5 text-[10px] text-[#A0A7B5] hover:text-white disabled:opacity-50"
                            >
                              {trackingFace ? 'Tracking...' : 'Re-track'}
                            </button>
                          )}
                          <input
                            type="checkbox"
                            checked={faceTrackingEnabled}
                            onChange={(e) => setFaceTrackingEnabled(e.target.checked)}
                            className="h-4 w-4 accent-[#26D9C3]"
                          />
                        </div>
                      </div>

                      {faceTrackingEnabled ? (
                        <p className="text-[11px] text-[#A0A7B5]">
                          {trackingFace
                            ? 'Scanning frames for speaker face...'
                            : faceTrack
                            ? `Active (${faceTrack.method === 'yunet_neural' ? 'YuNet Neural' : 'Motion'}) • ${Math.round(
                                faceTrack.faces_found_ratio * 100
                              )}% face lock • ${faceTrack.keyframes.length} keyframes`
                            : 'Automatically pans 9:16 crop to follow the active speaker.'}
                        </p>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-[#A0A7B5]">
                            <span>Manual Crop Focus (Left / Right)</span>
                            <span className="font-mono text-white">{Math.round(manualFocusX * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={0.1}
                            max={0.9}
                            step={0.01}
                            value={manualFocusX}
                            onChange={(e) => setManualFocusX(Number(e.target.value))}
                            className="w-full accent-[#7657FF]"
                          />
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#262C38] bg-[#11151D] p-3.5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                          <Type className="h-3.5 w-3.5 text-[#26D9C3]" />
                          AI Animated Captions
                        </span>
                        <input
                          type="checkbox"
                          checked={captionsEnabled}
                          onChange={(e) => setCaptionsEnabled(e.target.checked)}
                          className="h-4 w-4 accent-[#7657FF]"
                        />
                      </div>

                      {captionsEnabled && (
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-2 gap-2.5">
                            <select
                              value={captionStyle}
                              onChange={(e) => setCaptionStyle(e.target.value as typeof captionStyle)}
                              className="rounded-lg border border-[#262C38] bg-[#171C26] px-2.5 py-1.5 text-xs text-white"
                            >
                              <option value="ae_impact">AE Impact (Kinetic Pop)</option>
                              <option value="ae_smooth">AE Smooth Glow</option>
                              <option value="ae_creator">AE Creator Highlight</option>
                              <option value="bold_pop">Bold Pop</option>
                              <option value="clean_minimal">Clean Minimal</option>
                              <option value="neon_glow">Neon Glow</option>
                              <option value="boxed">Boxed Pill</option>
                            </select>

                            <select
                              value={animationMode}
                              onChange={(e) => setAnimationMode(e.target.value as 'impact' | 'smooth')}
                              className="rounded-lg border border-[#262C38] bg-[#171C26] px-2.5 py-1.5 text-xs text-white"
                            >
                              <option value="impact">Motion: Impact</option>
                              <option value="smooth">Motion: Smooth</option>
                            </select>

                            <select
                              value={position}
                              onChange={(e) => setPosition(e.target.value as typeof position)}
                              className="rounded-lg border border-[#262C38] bg-[#171C26] px-2.5 py-1.5 text-xs text-white"
                            >
                              <option value="bottom">Bottom</option>
                              <option value="center">Center</option>
                              <option value="top">Top</option>
                            </select>

                            <select
                              value={fontFamily}
                              onChange={(e) => setFontFamily(e.target.value)}
                              className="rounded-lg border border-[#262C38] bg-[#171C26] px-2.5 py-1.5 text-xs text-white"
                            >
                              <option value="Arial">Arial</option>
                              <option value="Impact">Impact</option>
                              <option value="Verdana">Verdana</option>
                              <option value="Georgia">Georgia</option>
                            </select>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#A0A7B5] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={emphasizeKeywords}
                                onChange={(e) => setEmphasizeKeywords(e.target.checked)}
                                className="h-3.5 w-3.5 accent-[#26D9C3]"
                              />
                              <span>Auto-emphasize key words</span>
                            </label>

                            <div className="flex items-center gap-2 rounded-lg border border-[#262C38] bg-[#171C26] px-2.5 py-1">
                              <span className="text-[11px] text-[#A0A7B5]">Colors</span>
                              <input
                                type="color"
                                value={primaryColor}
                                onChange={(e) => setPrimaryColor(e.target.value)}
                                title="Primary text color"
                                className="h-4 w-4 cursor-pointer bg-transparent border-0"
                              />
                              <input
                                type="color"
                                value={highlightColor}
                                onChange={(e) => setHighlightColor(e.target.value)}
                                title="Active word highlight color"
                                className="h-4 w-4 cursor-pointer bg-transparent border-0"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#262C38]/70">
                            <span className="text-[11px] text-[#A0A7B5]">Export SRT subtitles</span>
                            <div className="flex items-center gap-2">
                              <select
                                value={srtWordsPerCue}
                                onChange={(e) => setSrtWordsPerCue(Number(e.target.value) as 1 | 2 | 3)}
                                className="rounded-lg border border-[#262C38] bg-[#171C26] px-2 py-1 text-[11px] text-white"
                                aria-label="Words per SRT cue"
                              >
                                <option value={1}>1 word</option>
                                <option value={2}>2 words</option>
                                <option value={3}>3 words</option>
                              </select>
                              <button
                                type="button"
                                onClick={handleDownloadClipSrt}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#26D9C3]/40 bg-[#26D9C3]/10 px-2.5 py-1 text-[11px] font-semibold text-[#26D9C3] hover:bg-[#26D9C3]/20"
                              >
                                <FileText className="h-3 w-3" />
                                Download SRT
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* AutoClip-style Post Kit (Hook Title + Description + Hashtags) */}
                    <div className="rounded-xl border border-[#262C38] bg-[#11151D] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">Hook Title &amp; Post Kit</span>
                        <button
                          type="button"
                          onClick={handleCopyPostKit}
                          className="inline-flex items-center gap-1 rounded-md border border-[#262C38] bg-[#171C26] px-2 py-0.5 text-[10px] font-medium text-[#26D9C3] hover:border-[#26D9C3]/50"
                        >
                          <Copy className="h-3 w-3" />
                          Copy Post Kit
                        </button>
                      </div>
                      <input
                        type="text"
                        value={editableHookTitle}
                        onChange={(e) => setEditableHookTitle(e.target.value)}
                        placeholder="Hook title..."
                        className="w-full rounded-lg border border-[#262C38] bg-[#171C26] px-2.5 py-1.5 text-xs font-medium text-white focus:border-[#7657FF] focus:outline-none"
                      />
                      {selectedClip.hashtags && selectedClip.hashtags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {selectedClip.hashtags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-md bg-[#7657FF]/10 border border-[#7657FF]/30 px-1.5 py-0.5 text-[10px] text-[#C4B5FD]"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-4 pt-1 text-[11px] text-[#A0A7B5]">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={audioMastering}
                            onChange={(e) => setAudioMastering(e.target.checked)}
                            className="h-3.5 w-3.5 accent-[#26D9C3]"
                          />
                          <span>-14 LUFS Audio Mastering</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={hookBannerEnabled}
                            onChange={(e) => setHookBannerEnabled(e.target.checked)}
                            className="h-3.5 w-3.5 accent-[#7657FF]"
                          />
                          <span>3s Hook Title Banner</span>
                        </label>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs text-[#A0A7B5] mb-1">
                        Transcript / Fallback Caption
                      </label>
                      <textarea
                        rows={2}
                        value={editableTranscript}
                        onChange={(e) => setEditableTranscript(e.target.value)}
                        className="w-full rounded-xl border border-[#262C38] bg-[#11151D] p-2.5 text-xs text-white focus:border-[#7657FF] focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={handleExportSingle}
                        className="sm:col-span-8 flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7657FF] to-[#26D9C3] px-4 py-2.5 text-sm font-bold text-white shadow-lg hover:opacity-95 disabled:opacity-50"
                      >
                        {exporting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4" />
                        )}
                        <span>Export 9:16 Short</span>
                      </button>

                      <button
                        type="button"
                        disabled={exportingCover}
                        onClick={handleExportCover}
                        className="sm:col-span-4 flex items-center justify-center gap-1.5 rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2.5 text-xs font-semibold text-white hover:border-[#26D9C3]/60 disabled:opacity-50"
                      >
                        {exportingCover ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ImageIcon className="h-3.5 w-3.5 text-[#26D9C3]" />
                        )}
                        <span>9:16 Cover</span>
                      </button>
                    </div>
                  </div>
                </div>

                {exportJob && (
                  <div className="rounded-xl border border-[#262C38] bg-[#11151D] p-3 text-xs space-y-1.5">
                    <div className="flex justify-between text-white">
                      <span>{exportJob.message}</span>
                      <span className="font-mono text-[#26D9C3]">{Math.round(exportJob.progress)}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#262C38] overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#7657FF] to-[#26D9C3]"
                        style={{ width: `${Math.max(5, exportJob.progress)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

