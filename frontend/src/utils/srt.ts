import type { AIClipWord } from '../services/api';
import {
  getActiveBrowserFolder,
  saveBlobToActiveBrowserFolder,
} from './localFolder';

const SENTENCE_END_RE = /[.!?।？！…]+["')\]]*$/;
const SPEAKER_PREFIX_RE = /^\s*(?:&gt;|>){2,}\s*/;
const PURE_SYMBOL_RE = /^[\s♪♫♩♬✦★•\-_>=<]+$/;
const SDH_RE =
  /^\s*[\[(]\s*(music|song|applause|clapping|cheering|laughter|laugh|laughing|chuckles|sigh|sighs|cough|coughs|screaming|whispering|noise|sound|sounds|sfx|music playing)\s*[\])]\s*$/i;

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
  const maxWords = Math.max(1, Math.min(3, wordsPerCue));
  const cleaned: Array<{ word: string; start: number; end: number }> = [];

  for (const w of words) {
    let text = w.word.trim().replace(SPEAKER_PREFIX_RE, '').trim();
    if (!text || PURE_SYMBOL_RE.test(text) || SDH_RE.test(text)) continue;
    const start = Math.max(0, w.start - offset);
    let end = Math.max(start + 0.05, w.end - offset);
    if (end - start > 1.8) end = start + 1.8;
    cleaned.push({ word: text, start, end });
  }

  if (cleaned.length === 0) return '';

  // Pause & sentence-aware natural cue grouping (Cueaxis-style)
  const groups: Array<typeof cleaned> = [];
  let current: typeof cleaned = [];
  for (const item of cleaned) {
    if (current.length > 0) {
      const prev = current[current.length - 1];
      const gap = item.start - prev.end;
      const sentenceEnded = SENTENCE_END_RE.test(prev.word);
      if (current.length >= maxWords || gap >= 0.45 || sentenceEnded) {
        groups.push(current);
        current = [];
      }
    }
    current.push(item);
  }
  if (current.length > 0) groups.push(current);

  const cues: Array<{ start: number; end: number; text: string }> = [];
  const minDur = 0.18;
  for (const grp of groups) {
    const text = grp.map((item) => item.word).join(' ').trim();
    if (!text) continue;
    let start = Math.max(0, grp[0].start);
    let end = Math.max(start + minDur, grp[grp.length - 1].end);

    if (cues.length > 0) {
      const prev = cues[cues.length - 1];
      if (start < prev.end) {
        if (prev.end - prev.start > minDur) {
          prev.end = Math.max(prev.start + 0.08, start - 0.01);
        }
        start = Math.max(start, prev.end);
        if (end <= start) end = start + minDur;
      }
    }

    cues.push({ start, end, text });
  }

  return (
    cues
      .map(
        (cue, i) =>
          `${i + 1}\n${formatSrtTimestamp(cue.start)} --> ${formatSrtTimestamp(cue.end)}\n${cue.text}`
      )
      .join('\n\n') + '\n'
  );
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
