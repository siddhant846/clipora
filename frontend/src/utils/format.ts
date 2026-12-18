export function formatDuration(seconds?: number | null): string {
  if (seconds == null || Number.isNaN(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function parseTimestamp(input: string): number | null {
  const cleaned = input.trim();
  if (!cleaned) return null;
  const parts = cleaned.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

export function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return 'Unknown size';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function detectClientPlatformHint(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host.includes('youtube.com') || host === 'youtu.be') return 'YouTube';
    if (host.includes('instagram.com') || host === 'instagr.am') return 'Instagram';
    if (host.includes('facebook.com') || host === 'fb.watch' || host === 'fb.com') return 'Facebook';
    if (host.includes('tiktok.com')) return 'TikTok';
    if (host.includes('twitter.com') || host === 'x.com' || host === 't.co') return 'X (Twitter)';
    if (host.includes('reddit.com') || host === 'v.redd.it' || host === 'redd.it') return 'Reddit';
    if (host.includes('pinterest.com') || host === 'pin.it') return 'Pinterest';
    if (host.includes('vimeo.com')) return 'Vimeo';
    if (host.includes('dailymotion.com') || host === 'dai.ly') return 'Dailymotion';
    if (host.includes('linkedin.com')) return 'LinkedIn';
    if (host.includes('snapchat.com')) return 'Snapchat';
    return 'Web Link';
  } catch {
    return null;
  }
}

