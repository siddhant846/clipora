import type { AIClipWord } from '../services/api';
import {
  getActiveBrowserFolder,
  saveBlobToActiveBrowserFolder,
} from './localFolder';

export function formatSrtTimestamp(seconds: number): string {
  const sec = Math.max(0, seconds);
  const totalMs = Math.round(sec * 1000);
  const ms = totalMs % 1000;
  const totalS = Math.floor(totalMs / 1000);
  const s = totalS % 60;
  const totalM = Math.floor(totalS / 60);
  const m = totalM % 60;
  const h = Math.floor(totalM / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function buildSrtFromWords(
  words: AIClipWord[],
  wordsPerCue: 1 | 2 | 3,
  offset = 0
): string {
  const size = Math.max(1, Math.min(3, wordsPerCue));
  const cleaned = words
    .map((w) => {
      const start = Math.max(0, w.start - offset);
      const end = Math.max(start + 0.05, w.end - offset);
      return { word: w.word.trim(), start, end };
    })
    .filter((w) => w.word.length > 0);

  if (cleaned.length === 0) return '';

  const blocks: string[] = [];
  let idx = 1;
  for (let i = 0; i < cleaned.length; i += size) {
    const chunk = cleaned.slice(i, i + size);
    const start = chunk[0].start;
    let end = chunk[chunk.length - 1].end;
    if (end <= start) end = start + 0.2;
    const text = chunk.map((item) => item.word).join(' ');
    blocks.push(
      `${idx}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${text}`
    );
    idx += 1;
  }

  return blocks.join('\n\n') + '\n';
}

export async function saveSrtFile(
  srtContent: string,
  filename: string
): Promise<string | null> {
  const blob = new Blob([srtContent], { type: 'application/x-subrip;charset=utf-8' });
  try {
    const activeFolder = await getActiveBrowserFolder();
    if (activeFolder) {
      const savedRel = await saveBlobToActiveBrowserFolder(blob, filename);
      if (savedRel) return savedRel;
    }
  } catch {
    // Fall back to standard browser download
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

