from __future__ import annotations

import array
import math
import os
import re
import uuid
import wave
from pathlib import Path
from typing import TYPE_CHECKING, Any, Dict, List, Optional, Tuple

from app.config import settings
from app.utils.subproc import run_command_capture

if TYPE_CHECKING:
    from app.services.download_manager import JobRecord

_WHISPER_MODELS: Dict[str, Any] = {}
ALLOWED_WHISPER_MODELS = {"tiny", "base", "small", "medium"}


def _get_whisper_model(model_name: Optional[str] = None):
    chosen = (model_name or settings.WHISPER_MODEL or "base").strip().lower()
    if chosen not in ALLOWED_WHISPER_MODELS:
        chosen = "base"
    if chosen not in _WHISPER_MODELS:
        from faster_whisper import WhisperModel

        threads = min(8, os.cpu_count() or 4)
        _WHISPER_MODELS[chosen] = WhisperModel(
            chosen,
            device="cpu",
            compute_type="int8",
            cpu_threads=threads,
        )
    return _WHISPER_MODELS[chosen]


def _compute_audio_energy_per_sec(wav_path: Path) -> List[float]:
    """Compute normalized RMS audio energy (0..1) for each 1-second window."""
    energies: List[float] = []
    with wave.open(str(wav_path), "rb") as wf:
        rate = wf.getframerate()
        channels = wf.getnchannels()
        frames_per_sec = rate * channels
        while True:
            raw = wf.readframes(rate)
            if not raw:
                break
            samples = array.array("h")
            samples.frombytes(raw[: len(raw) - (len(raw) % 2)])
            if not samples:
                energies.append(0.0)
                continue
            sq_sum = sum(s * s for s in samples)
            rms = math.sqrt(sq_sum / max(1, len(samples)))
            energies.append(rms)

    if not energies:
        return []
    peak = max(energies) or 1.0
    return [round(e / peak, 3) for e in energies]


CATEGORY_KEYWORDS = {
    "Funny / High-Energy": {"laugh", "funny", "hilarious", "crazy", "insane", "wait", "what", "lol", "omg", "joke"},
    "Motivational": {"never", "believe", "success", "dream", "focus", "grind", "work", "mindset", "win", "possible"},
    "Emotional": {"love", "heart", "feel", "cry", "story", "remember", "family", "life", "grateful", "pain"},
    "Informative": {"how", "why", "secret", "tip", "step", "trick", "learn", "tutorial", "mistake", "reason", "fact"},
}

HOOK_WORDS = {"why", "how", "secret", "stop", "never", "mistake", "wait", "actually", "truth", "best", "worst", "watch"}


def _classify_and_score(
    text: str,
    start: float,
    end: float,
    energies: List[float],
) -> Tuple[str, int, str]:
    words = re.findall(r"[A-Za-z']+", text.lower())
    duration = max(1.0, end - start)
    wps = len(words) / duration

    # Category matching
    best_cat = "Key Insight"
    best_hits = 0
    word_set = set(words)
    for cat, kws in CATEGORY_KEYWORDS.items():
        hits = len(word_set & kws)
        if hits > best_hits:
            best_hits = hits
            best_cat = cat

    # Heuristic predicted engagement score (45..96)
    score = 52.0
    reasons: List[str] = []

    # 1. Hook strength in opening words
    opening = set(words[:12])
    if "?" in text[:80]:
        score += 12
        reasons.append("Strong question hook")
    if opening & HOOK_WORDS:
        score += 10
        reasons.append("Curiosity/action opener")

    # 2. Speech pacing (sweet spot 1.8 - 3.6 words/sec)
    if 1.8 <= wps <= 3.6:
        score += 12
        reasons.append("Engaging speech pace")
    elif wps > 1.0:
        score += 5

    # 3. Audio energy dynamics
    s_idx = max(0, int(start))
    e_idx = min(len(energies), int(math.ceil(end)))
    if e_idx > s_idx:
        slice_e = energies[s_idx:e_idx]
        avg_e = sum(slice_e) / len(slice_e)
        max_e = max(slice_e)
        if max_e - avg_e > 0.25 or avg_e > 0.35:
            score += 11
            reasons.append("High vocal energy peaks")

    # 4. Optimal short-form length (18s - 45s)
    if 18 <= duration <= 45:
        score += 7
    elif duration >= 12:
        score += 3

    final_score = max(40, min(96, int(round(score))))
    reason_text = " • ".join(reasons) if reasons else "Coherent self-contained segment"
    return best_cat, final_score, reason_text


def _make_clip_title(text: str, category: str) -> str:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return f"{category} Highlight"
    words = cleaned.split(" ")
    snippet = " ".join(words[:7]).rstrip(",.;:!?")
    return f"{snippet}..." if len(words) > 7 else snippet


async def analyze_video_for_clips(
    video_path: Path,
    work_dir: Path,
    min_clip_sec: float = 15.0,
    max_clip_sec: float = 55.0,
    job: Optional["JobRecord"] = None,
) -> Dict[str, Any]:
    """Extract audio, run Whisper + energy analysis, and return scored clip suggestions."""
    wav_path = work_dir / "ai_audio.wav"
    if job:
        job.progress = 48.0
        job.message = "Extracting audio track for AI analysis..."

    rc, _, err = await run_command_capture(
        [
            "ffmpeg", "-y",
            "-i", str(video_path),
            "-vn", "-ac", "1", "-ar", "16000",
            "-af", "highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11",
            "-f", "wav",
            str(wav_path),
        ],
        timeout=180,
    )
    if rc != 0 or not wav_path.exists():
        raise RuntimeError(f"Could not extract audio for AI analysis: {err.decode('utf-8', errors='ignore')[-200:]}")

    energies = _compute_audio_energy_per_sec(wav_path)
    total_duration = float(len(energies)) if energies else 0.0

    if job:
        job.progress = 55.0
        job.message = "Loading Whisper speech model..."

    # Run faster-whisper in worker thread with greedy decoding (beam_size=1) for 3-4x faster CPU speed
    import asyncio

    def _transcribe():
        model = _get_whisper_model(settings.WHISPER_MODEL)
        segs, info = model.transcribe(
            str(wav_path),
            beam_size=5,
            best_of=5,
            temperature=0.0,
            condition_on_previous_text=True,
            word_timestamps=True,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 400},
            initial_prompt="Accurate verbatim transcription with proper punctuation and capitalization.",
        )
        dur_ref = float(getattr(info, "duration", total_duration) or total_duration or 1.0)
        parsed_segs = []
        for s in segs:
            words_list = []
            if s.words:
                for w in s.words:
                    words_list.append({
                        "word": w.word.strip(),
                        "start": round(float(w.start), 3),
                        "end": round(float(w.end), 3),
                    })
            parsed_segs.append({
                "start": float(s.start),
                "end": float(s.end),
                "text": s.text.strip(),
                "words": words_list,
            })
            if job:
                pct = 55.0 + min(40.0, (float(s.end) / max(1.0, dur_ref)) * 40.0)
                job.progress = round(pct, 1)
                job.message = f"Transcribing speech ({int(s.end)}s / {int(dur_ref)}s)..."
        return parsed_segs, getattr(info, "language", "en"), dur_ref

    segments, language, detected_dur = await asyncio.to_thread(_transcribe)
    if detected_dur > total_duration:
        total_duration = detected_dur

    clips: List[Dict[str, Any]] = []

    if segments:
        bucket_start: Optional[float] = None
        bucket_end: float = 0.0
        bucket_texts: List[str] = []
        bucket_words: List[Dict[str, Any]] = []

        for seg in segments:
            if bucket_start is None:
                bucket_start = seg["start"]
            bucket_end = seg["end"]
            if seg["text"]:
                bucket_texts.append(seg["text"])
            bucket_words.extend(seg["words"])

            span = bucket_end - bucket_start
            ends_sentence = seg["text"].endswith((".", "!", "?"))
            if (span >= min_clip_sec and ends_sentence) or span >= max_clip_sec:
                full_text = " ".join(bucket_texts).strip()
                cat, score, reason = _classify_and_score(full_text, bucket_start, bucket_end, energies)
                clips.append({
                    "id": uuid.uuid4().hex[:10],
                    "title": _make_clip_title(full_text, cat),
                    "start_time": round(bucket_start, 2),
                    "end_time": round(bucket_end, 2),
                    "duration": round(bucket_end - bucket_start, 2),
                    "category": cat,
                    "engagement_score": score,
                    "reason": reason,
                    "transcript": full_text,
                    "words": bucket_words,
                })
                bucket_start = None
                bucket_texts = []
                bucket_words = []

        # Remainder segment if >= 8s
        if bucket_start is not None and (bucket_end - bucket_start) >= 8.0:
            full_text = " ".join(bucket_texts).strip()
            cat, score, reason = _classify_and_score(full_text, bucket_start, bucket_end, energies)
            clips.append({
                "id": uuid.uuid4().hex[:10],
                "title": _make_clip_title(full_text, cat),
                "start_time": round(bucket_start, 2),
                "end_time": round(bucket_end, 2),
                "duration": round(bucket_end - bucket_start, 2),
                "category": cat,
                "engagement_score": score,
                "reason": reason,
                "transcript": full_text,
                "words": bucket_words,
            })

    # Fallback if video has no speech (e.g. music/visual reel)
    if not clips and total_duration >= 5.0:
        win = min(30.0, total_duration)
        best_start = 0.0
        if energies and total_duration > win:
            w_int = int(win)
            best_sum = -1.0
            for i in range(0, max(1, len(energies) - w_int + 1)):
                s = sum(energies[i : i + w_int])
                if s > best_sum:
                    best_sum = s
                    best_start = float(i)
        end_t = min(total_duration, best_start + win)
        clips.append({
            "id": uuid.uuid4().hex[:10],
            "title": "Peak Audio Energy Highlight",
            "start_time": round(best_start, 2),
            "end_time": round(end_t, 2),
            "duration": round(end_t - best_start, 2),
            "category": "Funny / High-Energy",
            "engagement_score": 68,
            "reason": "Highest audio energy window (minimal speech detected)",
            "transcript": "",
            "words": [],
        })

    clips.sort(key=lambda c: c["engagement_score"], reverse=True)
    return {
        "duration": round(total_duration, 2),
        "language": language,
        "clips": clips[:12],
    }

