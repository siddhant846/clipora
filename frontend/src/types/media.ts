export type PlatformStatus = 'supported' | 'limited' | 'coming_soon';

export interface PlatformInfo {
  id: string;
  name: string;
  status: PlatformStatus;
  description: string;
  supports_trim: boolean;
  supports_audio: boolean;
  notes?: string | null;
}

export interface QualityOption {
  quality: string;
  height: number;
  exts: string[];
  filesize?: number | null;
}

export interface AnalyzeResponse {
  url: string;
  platform: string;
  platform_name: string;
  platform_status: PlatformStatus;
  title: string;
  uploader?: string | null;
  duration?: number | null;
  thumbnail?: string | null;
  thumbnails: string[];
  qualities: QualityOption[];
  available_formats: string[];
  preview_url?: string | null;
  audio_available: boolean;
  estimated_filesize?: number | null;
  warnings: string[];
}

export type JobState = 'pending' | 'downloading' | 'processing' | 'completed' | 'failed';

export interface JobStatusResponse {
  job_id: string;
  status: JobState;
  progress: number;
  message: string;
  filename?: string | null;
  filesize?: number | null;
  error?: string | null;
  download_url?: string | null;
  saved_path?: string | null;
}

export interface BatchItem {
  id: string;
  url: string;
  title?: string;
  platform?: string;
  quality: string;
  format: 'mp4' | 'webm';
  status: 'queued' | 'analyzing' | JobState;
  progress: number;
  message: string;
  downloadUrl?: string;
  filename?: string;
  error?: string;
}

export interface HistoryItem {
  id: string;
  title: string;
  platform: string;
  type: 'video' | 'audio' | 'trim' | 'thumbnail' | 'convert' | 'srt';
  qualityOrFormat: string;
  filename: string;
  timestamp: number;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

