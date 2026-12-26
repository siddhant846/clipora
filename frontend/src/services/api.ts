import type {
  AnalyzeResponse,
  JobStatusResponse,
  PlatformInfo,
} from '../types/media';
import {
  getActiveBrowserFolder,
  saveBlobToActiveBrowserFolder,
} from '../utils/localFolder';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '/api';

export function resolveApiUrl(path: string): string {
  if (!path) return path;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  if (API_BASE.startsWith('http') && path.startsWith('/api/')) {
    return `${API_BASE}${path.slice(4)}`;
  }
  return path;
}

async function handleResponse<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      try {
        const data = await res.json();
        if (data?.detail) {
          message = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
        }
      } catch {
        // ignore json parse failure
      }
    }
    throw new Error(message);
  }
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Backend API is not connected to this Firebase Hosting site yet. Run Clipora locally or deploy the backend to Cloud Run (see DEPLOY_FIREBASE.md).'
    );
  }
  return res.json() as Promise<T>;
}

export async function analyzeVideo(url: string): Promise<AnalyzeResponse> {
  const res = await fetch(`${API_BASE}/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  return handleResponse<AnalyzeResponse>(res);
}

export async function fetchPlatforms(): Promise<PlatformInfo[]> {
  const res = await fetch(`${API_BASE}/platforms`);
  return handleResponse<PlatformInfo[]>(res);
}

export async function startVideoDownload(
  url: string,
  quality: string,
  format: 'mp4' | 'webm',
  title?: string
): Promise<{ job_id: string; direct_url?: string | null; filename?: string | null }> {
  const res = await fetch(`${API_BASE}/download`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, quality, format, title }),
  });
  return handleResponse<{ job_id: string; direct_url?: string | null; filename?: string | null }>(res);
}

export async function startTrimDownload(
  url: string,
  start_time: number,
  end_time: number,
  quality: string,
  precise: boolean,
  title?: string
): Promise<{ job_id: string }> {
  const res = await fetch(`${API_BASE}/trim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, start_time, end_time, quality, precise, title }),
  });
  return handleResponse<{ job_id: string }>(res);
}

export async function startAudioDownload(
  url: string,
  format: 'mp3' | 'wav',
  bitrate: '128' | '192' | '320',
  title?: string
): Promise<{ job_id: string }> {
  const res = await fetch(`${API_BASE}/audio`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, format, bitrate, title }),
  });
  return handleResponse<{ job_id: string }>(res);
}

export async function startSubtitleDownload(
  url: string,
  words_per_cue: 1 | 2 | 3,
  title?: string
): Promise<{ job_id: string }> {
  const res = await fetch(`${API_BASE}/subtitles`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, words_per_cue, title }),
  });
  return handleResponse<{ job_id: string }>(res);
}

export async function startTranscribeJob(payload: {
  file?: File;
  url?: string;
  words_per_cue: 1 | 2 | 3;
  model_size?: 'tiny' | 'base' | 'small' | 'medium';
  language?: string;
  remove_sdh?: boolean;
}): Promise<{ job_id: string }> {
  const form = new FormData();
  form.append('words_per_cue', String(payload.words_per_cue));
  form.append('remove_sdh', String(payload.remove_sdh ?? true));
  if (payload.model_size) form.append('model_size', payload.model_size);
  if (payload.language && payload.language !== 'auto') form.append('language', payload.language);
  if (payload.file) form.append('file', payload.file);
  if (payload.url) form.append('url', payload.url);
  const res = await fetch(`${API_BASE}/transcribe`, {
    method: 'POST',
    body: form,
  });
  return handleResponse<{ job_id: string }>(res);
}

export async function convertVideoFile(
  file: File,
  targetFormat: 'mp4' | 'webm' | 'mp3' | 'wav'
): Promise<{ job_id: string }> {
  const form = new FormData();
  form.append('file', file);
  form.append('target_format', targetFormat);
  const res = await fetch(`${API_BASE}/convert`, {
    method: 'POST',
    body: form,
  });
  return handleResponse<{ job_id: string }>(res);
}

export async function getJobStatus(jobId: string): Promise<JobStatusResponse> {
  const res = await fetch(`${API_BASE}/status/${encodeURIComponent(jobId)}`);
  return handleResponse<JobStatusResponse>(res);
}

export async function pollJobUntilDone(
  jobId: string,
  onProgress: (status: JobStatusResponse) => void
): Promise<JobStatusResponse> {
  while (true) {
    const status = await getJobStatus(jobId);
    if (status.download_url) {
      status.download_url = resolveApiUrl(status.download_url);
    }
    onProgress(status);
    if (status.status === 'completed') {
      return status;
    }
    if (status.status === 'failed') {
      throw new Error(status.error || status.message || 'Processing failed.');
    }
    await new Promise((resolve) => setTimeout(resolve, 450));
  }
}

export async function triggerFileDownload(
  downloadUrl: string,
  filename?: string | null
): Promise<string | null> {
  const resolved = resolveApiUrl(downloadUrl);
  const targetName = filename || 'clipora_media.mp4';

  // If user selected a local PC folder via File System Access API, write directly there
  try {
    const activeFolder = await getActiveBrowserFolder();
    if (activeFolder) {
      const res = await fetch(resolved);
      if (res.ok) {
        const blob = await res.blob();
        const savedRel = await saveBlobToActiveBrowserFolder(blob, targetName);
        if (savedRel) return savedRel;
      }
    }
  } catch {
    // Fall back to standard browser download if permission or write fails
  }

  const link = document.createElement('a');
  link.href = resolved;
  if (filename) link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return null;
}

export async function downloadThumbnailFile(url: string, thumbnailUrl?: string | null): Promise<void> {
  const res = await fetch(`${API_BASE}/thumbnail`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, thumbnail_url: thumbnailUrl }),
  });
  if (!res.ok) {
    let msg = 'Failed to download thumbnail.';
    try {
      const err = await res.json();
      if (err?.detail) msg = err.detail;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = 'clipora_thumbnail.jpg';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objectUrl);
}

export interface DownloadSettingsResponse {
  download_path: string | null;
  download_paths: string[];
  active_download_path: string | null;
  message?: string;
}

export async function getDownloadSettings(): Promise<DownloadSettingsResponse> {
  const res = await fetch(`${API_BASE}/settings`);
  return handleResponse<DownloadSettingsResponse>(res);
}

export async function saveDownloadSettings(payload: {
  download_paths: string[];
  active_download_path: string | null;
}): Promise<DownloadSettingsResponse> {
  const res = await fetch(`${API_BASE}/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse<DownloadSettingsResponse>(res);
}

export interface AIClipWord {
  word: string;
  start: number;
  end: number;
}

export interface AIClipScoreBreakdown {
  hook: number;
  pacing: number;
  energy: number;
  completeness: number;
}

export interface AIClipSuggestion {
  id: string;
  title: string;
  hook_title?: string;
  description?: string;
  hashtags?: string[];
  start_time: number;
  end_time: number;
  duration: number;
  category: string;
  engagement_score: number;
  score_breakdown?: AIClipScoreBreakdown;
  score_source?: 'local_heuristic' | 'byok_llm';
  reason: string;
  transcript: string;
  words: AIClipWord[];
}

export interface AIAnalyzeResult {
  session_id: string;
  source_preview_url: string;
  duration: number;
  language: string;
  score_disclaimer?: string;
  clips: AIClipSuggestion[];
}

export async function startAIStudioAnalysis(payload: {
  url?: string;
  file?: File;
  min_clip_sec?: number;
  max_clip_sec?: number;
  min_score?: number;
  max_clips?: number;
  llm_api_key?: string;
  llm_base_url?: string;
  llm_model?: string;
}): Promise<{ job_id: string }> {
  const form = new FormData();
  if (payload.file) form.append('file', payload.file);
  if (payload.url) form.append('url', payload.url);
  if (payload.min_clip_sec !== undefined) form.append('min_clip_sec', String(payload.min_clip_sec));
  if (payload.max_clip_sec !== undefined) form.append('max_clip_sec', String(payload.max_clip_sec));
  if (payload.min_score !== undefined) form.append('min_score', String(payload.min_score));
  if (payload.max_clips !== undefined) form.append('max_clips', String(payload.max_clips));
  if (payload.llm_api_key?.trim()) form.append('llm_api_key', payload.llm_api_key.trim());
  if (payload.llm_base_url?.trim()) form.append('llm_base_url', payload.llm_base_url.trim());
  if (payload.llm_model?.trim()) form.append('llm_model', payload.llm_model.trim());
  const res = await fetch(`${API_BASE}/ai-studio/analyze`, {
    method: 'POST',
    body: form,
  });
  return handleResponse<{ job_id: string }>(res);
}

export async function pollAIAnalysisUntilDone(
  jobId: string,
  onProgress: (status: JobStatusResponse) => void
): Promise<AIAnalyzeResult> {
  while (true) {
    const res = await fetch(`${API_BASE}/ai-studio/analyze-result/${encodeURIComponent(jobId)}`);
    const data = await handleResponse<{ job: JobStatusResponse; result: AIAnalyzeResult | null }>(res);
    onProgress(data.job);
    if (data.job.status === 'completed' && data.result) {
      data.result.source_preview_url = resolveApiUrl(data.result.source_preview_url);
      return data.result;
    }
    if (data.job.status === 'failed') {
      throw new Error(data.job.error || data.job.message || 'AI analysis failed.');
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

export interface FaceKeyframe {
  t: number;
  x: number;
  y: number;
  detected: boolean;
}

export interface FaceTrackResult {
  method: string;
  faces_found_ratio: number;
  keyframes: FaceKeyframe[];
}

export async function trackFaceInClip(
  session_id: string,
  start_time: number,
  end_time: number
): Promise<FaceTrackResult> {
  const res = await fetch(`${API_BASE}/ai-studio/track-face`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id, start_time, end_time }),
  });
  return handleResponse<FaceTrackResult>(res);
}

export async function exportShortCover(payload: {
  session_id: string;
  start_time: number;
  end_time: number;
  focus_x: number;
  clip_title: string;
}): Promise<string | null> {
  const res = await fetch(`${API_BASE}/ai-studio/export-cover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let msg = 'Failed to export cover image.';
    try {
      const err = await res.json();
      if (err?.detail) msg = err.detail;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const safeStem = (payload.clip_title || 'clipora_short').replace(/[^A-Za-z0-9._ -]+/g, ' ').trim().slice(0, 50) || 'clipora_short';
  const filename = `${safeStem}_cover.jpg`;
  try {
    const activeFolder = await getActiveBrowserFolder();
    if (activeFolder) {
      const savedRel = await saveBlobToActiveBrowserFolder(blob, filename);
      if (savedRel) return savedRel;
    }
  } catch {
    // fallback to browser download
  }
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objectUrl);
  return null;
}

export async function generateViralShort(payload: {
  session_id: string;
  start_time: number;
  end_time: number;
  layout: 'auto_reframe' | 'split_blur' | 'pip_speaker';
  captions_enabled: boolean;
  caption_style: 'ae_impact' | 'ae_smooth' | 'ae_creator' | 'bold_pop' | 'clean_minimal' | 'neon_glow' | 'boxed';
  animation_mode: 'impact' | 'smooth';
  emphasize_keywords: boolean;
  font_family: string;
  primary_color: string;
  highlight_color: string;
  position: 'bottom' | 'center' | 'top';
  words: AIClipWord[];
  transcript: string;
  clip_title: string;
  face_tracking_enabled?: boolean;
  manual_focus_x?: number | null;
  face_keyframes?: FaceKeyframe[] | null;
  audio_mastering?: boolean;
  hook_banner_enabled?: boolean;
  hook_banner_text?: string | null;
}): Promise<{ job_id: string }> {
  const res = await fetch(`${API_BASE}/ai-studio/generate-short`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse<{ job_id: string }>(res);
}

