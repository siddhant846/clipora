/**
 * Extract lightweight 16kHz mono 16-bit PCM WAV audio directly in the browser
 * so Clipora uploads ~1.9 MB/min of audio instead of 50–200 MB of video,
 * and allows the backend to skip FFmpeg completely.
 */

const TARGET_SAMPLE_RATE = 16000;
const MAX_CLIENT_DECODE_BYTES = 250 * 1024 * 1024; // 250 MB safety cap

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodePcm16Wav(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeString(view, 36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function extractFastAudioWav(file: File): Promise<{
  file: File;
  extracted: boolean;
  originalBytes: number;
  finalBytes: number;
}> {
  const originalBytes = file.size;

  // Skip if too large for safe browser decoding
  if (originalBytes > MAX_CLIENT_DECODE_BYTES) {
    return { file, extracted: false, originalBytes, finalBytes: originalBytes };
  }

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    return { file, extracted: false, originalBytes, finalBytes: originalBytes };
  }

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);

    const frameCount = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, frameCount, TARGET_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);

    const rendered = await offline.startRendering();
    const pcm = rendered.getChannelData(0);
    const wavBlob = encodePcm16Wav(pcm, TARGET_SAMPLE_RATE);

    // Only keep extracted WAV if it's actually smaller than the original
    if (wavBlob.size >= originalBytes) {
      return { file, extracted: false, originalBytes, finalBytes: originalBytes };
    }

    const stem = file.name.replace(/\.[^.]+$/, '') || 'clipora_audio';
    const wavFile = new File([wavBlob], `${stem}.wav`, { type: 'audio/wav' });
    return {
      file: wavFile,
      extracted: true,
      originalBytes,
      finalBytes: wavFile.size,
    };
  } catch {
    // Unsupported container/codec (e.g., MKV/FLV) -> fall back to uploading original file
    return { file, extracted: false, originalBytes, finalBytes: originalBytes };
  } finally {
    ctx.close().catch(() => {});
  }
}
