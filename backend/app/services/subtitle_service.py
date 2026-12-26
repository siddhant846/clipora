from __future__ import annotations

import asyncio
import json
import re
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.config import settings
from app.services.ai_studio.clip_finder import _get_whisper_model
from app.services.download_manager import JobRecord, download_manager
from app.services.platform_detector import detect_platform
from app.services.srt_cleanup import group_words_into_cues
from app.services.video_extractor import _friendly_ytdlp_error, get_cached_title
from app.utils.security import sanitize_filename
from app.utils.subproc import run_command_capture

_VTT_TIME_RE = re.compile(
    r"(?:(\d{2}):)?(\d{2}):(\d{2})\.(\d{3})\s*-->\s*(?:(\d{2}):)?(\d{2}):(\d{2})\.(\d{3})"
)
_TAG_RE = re.compile(r"<[^>]+>")


def format_srt_timestamp(seconds: float) -> str:
    sec = max(0.0, float(seconds))
    total_ms = int(round(sec * 1000))
    ms = total_ms % 1000
    total_s = total_ms // 1000
    s = total_s % 60
    total_m = total_s // 60
    m = total_m % 60
    h = total_m // 60
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def build_srt_from_words(
    words: List[Dict[str, Any]],
    words_per_cue: int = 2,
    offset: float = 0.0,
    remove_sdh: bool = True,
    smart_split: bool = True,
) -> str:
    """Group word-level timestamps into clean, monotonic, non-overlapping SRT cues.

    When smart_split is enabled (Cueaxis-style), breaks cues cleanly on natural pauses
    (>= 0.45s) and sentence endings, removes SDH noise/speaker tags, and repairs overlaps.
    """
    cues = group_words_into_cues(
        words=words,
        words_per_cue=words_per_cue,
        offset=offset,
        pause_break_sec=0.45 if smart_split else 9999.0,
        remove_sdh=remove_sdh,
        remove_speaker_tags=remove_sdh,
    )
    if not cues:
        return ""

    blocks = [
        f"{idx}\n"
        f"{format_srt_timestamp(cue['start'])} --> {format_srt_timestamp(cue['end'])}\n"
        f"{cue['text']}"
        for idx, cue in enumerate(cues, start=1)
    ]
    return "\n\n".join(blocks) + "\n"


def _vtt_match_to_seconds(h: Optional[str], m: str, s: str, ms: str) -> float:
    return int(h or 0) * 3600 + int(m) * 60 + int(s) + int(ms) / 1000.0


def parse_json3_to_words(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Parse YouTube json3 subtitle events into word-level timestamps."""
    words: List[Dict[str, Any]] = []
    events = data.get("events") or []
    for ev in events:
        if not isinstance(ev, dict):
            continue
        segs = ev.get("segs")
        if not segs:
            continue
        base_ms = float(ev.get("tStartMs", 0))
        dur_ms = float(ev.get("dDurationMs", 0))
        ev_end = (base_ms + dur_ms) / 1000.0

        raw_words: List[Dict[str, Any]] = []
        for seg in segs:
            utf8 = str(seg.get("utf8", ""))
            if not utf8 or utf8.strip() == "\n":
                continue
            t_offset = float(seg.get("tOffsetMs", 0))
            seg_start = (base_ms + t_offset) / 1000.0
            tokens = [t for t in utf8.split() if t]
            for tok in tokens:
                raw_words.append({"word": tok, "start": seg_start})

        if not raw_words:
            continue
        for idx, item in enumerate(raw_words):
            if idx + 1 < len(raw_words):
                end_t = max(item["start"] + 0.08, raw_words[idx + 1]["start"])
            else:
                end_t = max(item["start"] + 0.25, ev_end)
            words.append({"word": item["word"], "start": item["start"], "end": end_t})

    return words


def parse_vtt_to_words(vtt_text: str) -> List[Dict[str, Any]]:
    """Parse WebVTT cues into deduplicated word-level timestamps."""
    words: List[Dict[str, Any]] = []
    lines = vtt_text.splitlines()
    i = 0
    last_line_text = ""

    while i < len(lines):
        match = _VTT_TIME_RE.search(lines[i])
        if not match:
            i += 1
            continue

        start = _vtt_match_to_seconds(match.group(1), match.group(2), match.group(3), match.group(4))
        end = _vtt_match_to_seconds(match.group(5), match.group(6), match.group(7), match.group(8))
        i += 1

        cue_lines: List[str] = []
        while i < len(lines) and lines[i].strip():
            cleaned_line = _TAG_RE.sub("", lines[i]).strip()
            if cleaned_line:
                cue_lines.append(cleaned_line)
            i += 1

        if not cue_lines:
            continue

        cue_text = " ".join(cue_lines).strip()
        if not cue_text or cue_text == last_line_text:
            continue

        # Handle YouTube rolling VTT captions where new cues repeat previous words
        tokens = cue_text.split()
        prev_tokens = last_line_text.split()
        if prev_tokens and cue_text.startswith(last_line_text):
            tokens = tokens[len(prev_tokens) :]
        last_line_text = cue_text

        if not tokens:
            continue
        span = max(0.2, end - start)
        step = span / len(tokens)
        for idx, tok in enumerate(tokens):
            w_start = start + idx * step
            w_end = w_start + step
            words.append({"word": tok, "start": w_start, "end": w_end})

    return words


def _try_extract_platform_subtitles(work_dir: Path, url: str) -> List[Dict[str, Any]]:
    """Attempt to download existing manual/auto subtitles without downloading video."""
    import yt_dlp

    ydl_opts: Dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
        "writesubtitles": True,
        "writeautomaticsub": True,
        "subtitleslangs": ["en", "en-US", "en-GB", "en-orig", "hi", "all"],
        "subtitlesformat": "json3/vtt/best",
        "outtmpl": str(work_dir / "subs.%(ext)s"),
        "extractor_args": {
            "youtube": {
                "player_client": ["android_vr", "tv", "web"],
            }
        },
    }

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ydl.download([url])
    except Exception:
        return []

    json3_files = sorted(work_dir.glob("subs*.json3"))
    if json3_files:
        try:
            data = json.loads(json3_files[0].read_text(encoding="utf-8", errors="ignore"))
            parsed = parse_json3_to_words(data)
            if parsed:
                return parsed
        except Exception:
            pass

    vtt_files = sorted(work_dir.glob("subs*.vtt"))
    if vtt_files:
        try:
            text = vtt_files[0].read_text(encoding="utf-8", errors="ignore")
            parsed = parse_vtt_to_words(text)
            if parsed:
                return parsed
        except Exception:
            pass

    return []


def _is_ready_16k_mono_wav(path: Path) -> bool:
    """Return True if path is already 16kHz mono 16-bit PCM WAV (can skip FFmpeg completely)."""
    if path.suffix.lower() != ".wav":
        return False
    try:
        with wave.open(str(path), "rb") as wf:
            return (
                wf.getnchannels() == 1
                and wf.getframerate() == 16000
                and wf.getsampwidth() == 2
                and wf.getcomptype() == "NONE"
            )
    except Exception:
        return False


def _distribute_tokens_in_segment(
    text: str, start: float, end: float
) -> List[Dict[str, Any]]:
    """Fast character-length + punctuation weighted word timing within a Whisper segment."""
    tokens = text.strip().split()
    if not tokens:
        return []
    span = max(0.2, float(end) - float(start))
    weights = []
    for tok in tokens:
        base_w = max(1, len(re.sub(r"[^\w]", "", tok)) or len(tok))
        pause_bonus = 1.6 if tok.endswith((".", "!", "?")) else (0.9 if tok.endswith((",", ";", ":")) else 0.0)
        weights.append(base_w + pause_bonus)
    total_w = sum(weights) or 1.0
    out: List[Dict[str, Any]] = []
    cursor = float(start)
    for tok, w in zip(tokens, weights):
        dur = span * (w / total_w)
        out.append({"word": tok, "start": cursor, "end": cursor + dur})
        cursor += dur
    return out


async def _transcribe_file_to_words(
    job: JobRecord,
    media_path: Path,
    model_size: Optional[str] = None,
    language: Optional[str] = None,
    words_per_cue: int = 2,
) -> List[Dict[str, Any]]:
    already_wav = _is_ready_16k_mono_wav(media_path)
    wav_path = media_path if already_wav else (job.work_dir / "transcribe_audio.wav")
    job.status = "processing"

    if not already_wav:
        job.progress = 20.0
        job.message = "Extracting lightweight 16kHz speech audio..."
        rc, _, err = await run_command_capture(
            [
                "ffmpeg", "-y",
                "-i", str(media_path),
                "-vn", "-ac", "1", "-ar", "16000",
                "-af", "highpass=f=80,lowpass=f=7600",
                "-c:a", "pcm_s16le",
                "-f", "wav",
                str(wav_path),
            ],
            timeout=180,
        )
        if rc != 0 or not wav_path.exists():
            raise RuntimeError(f"FFmpeg audio prep failed: {err.decode('utf-8', errors='ignore')[-180:]}")
    else:
        job.progress = 30.0
        job.message = "Audio ready — skipping conversion for max speed!"

    clean_lang = (language or "").strip().lower() or None
    chosen_model = (model_size or "").strip().lower() or settings.WHISPER_MODEL
    job.progress = 38.0
    job.message = f"Transcribing with Whisper ({chosen_model})..."

    # Skip slow DTW word-timestamp alignment on tiny & base (including 1-word SRT) for ~2-3x faster CPU speed.
    # Uses fast character-weighted distribution within each Whisper segment instead.
    # Only run DTW when the user explicitly selects high-accuracy small/medium models.
    use_word_timestamps = chosen_model in ("small", "medium")

    def _transcribe_words() -> List[Dict[str, Any]]:
        model = _get_whisper_model(chosen_model)
        # Greedy decoding for tiny/base (~2.5x faster on CPU), narrow beam for small/medium
        beam = 2 if chosen_model in ("small", "medium") else 1

        def _run_pass(use_vad: bool) -> List[Dict[str, Any]]:
            transcribe_kwargs: Dict[str, Any] = {
                "beam_size": beam,
                "best_of": beam,
                "temperature": 0.0,
                "condition_on_previous_text": False,
                "compression_ratio_threshold": 2.4,
                "no_speech_threshold": 0.6,
                "word_timestamps": use_word_timestamps,
                "vad_filter": use_vad,
            }
            if chosen_model != "tiny":
                transcribe_kwargs["initial_prompt"] = (
                    "Accurate verbatim transcription with proper punctuation and capitalization."
                )
            if use_vad:
                transcribe_kwargs["vad_parameters"] = {
                    "min_silence_duration_ms": 350,
                    "speech_pad_ms": 200,
                }
            if clean_lang and clean_lang != "auto":
                transcribe_kwargs["language"] = clean_lang
            segs, info = model.transcribe(str(wav_path), **transcribe_kwargs)
            dur_ref = float(getattr(info, "duration", 1.0) or 1.0)
            out_words: List[Dict[str, Any]] = []
            last_pct = 38.0
            for s in segs:
                if use_word_timestamps and s.words:
                    for w in s.words:
                        tok = w.word.strip()
                        if tok:
                            out_words.append({
                                "word": tok,
                                "start": float(w.start),
                                "end": float(w.end),
                            })
                else:
                    out_words.extend(
                        _distribute_tokens_in_segment(s.text, float(s.start), float(s.end))
                    )
                pct = round(38.0 + min(54.0, (float(s.end) / max(1.0, dur_ref)) * 54.0), 1)
                if pct - last_pct >= 1.5:
                    last_pct = pct
                    job.progress = pct
                    job.message = f"Transcribing subtitles ({int(s.end)}s / {int(dur_ref)}s)..."
            return out_words

        words_out = _run_pass(use_vad=True)
        if not words_out:
            job.message = "Retrying transcription without silence filter..."
            words_out = _run_pass(use_vad=False)
        return words_out

    try:
        return await asyncio.to_thread(_transcribe_words)
    finally:
        if not already_wav:
            wav_path.unlink(missing_ok=True)


async def process_local_subtitle_transcription(
    job: JobRecord,
    input_path: Path,
    words_per_cue: int = 2,
    original_stem: str = "clipora_subtitles",
    model_size: Optional[str] = None,
    language: Optional[str] = None,
    remove_sdh: bool = True,
) -> None:
    try:
        words = await _transcribe_file_to_words(
            job,
            input_path,
            model_size=model_size,
            language=language,
            words_per_cue=words_per_cue,
        )
    finally:
        input_path.unlink(missing_ok=True)

    if not words:
        raise RuntimeError("No speech could be detected in this file.")

    job.status = "processing"
    job.progress = 95.0
    job.message = f"Cleaning & formatting SRT ({words_per_cue} word{'s' if words_per_cue > 1 else ''} per cue)..."

    srt_content = build_srt_from_words(
        words,
        words_per_cue=words_per_cue,
        remove_sdh=remove_sdh,
        smart_split=True,
    )
    out_file = job.work_dir / "subtitles.srt"
    out_file.write_text(srt_content, encoding="utf-8")

    download_manager.finalize_job(
        job,
        out_file,
        f"{sanitize_filename(original_stem)}_{words_per_cue}w.srt",
        "SRT subtitles ready",
    )


async def process_subtitle_extraction(
    job: JobRecord,
    url: str,
    words_per_cue: int = 2,
    title: Optional[str] = None,
    model_size: Optional[str] = None,
    language: Optional[str] = None,
    remove_sdh: bool = True,
) -> None:
    adapter = detect_platform(url)
    job.status = "downloading"
    job.progress = 10.0
    job.message = f"Checking existing subtitles on {adapter.name}..."

    words = await asyncio.to_thread(_try_extract_platform_subtitles, job.work_dir, url)

    if not words:
        # Fallback: download audio and transcribe word timestamps with Whisper
        job.progress = 20.0
        job.message = "No subtitles found; downloading audio for Whisper transcription..."

        audio_tmpl = str(job.work_dir / "sub_audio.%(ext)s")

        def _download_audio() -> None:
            import yt_dlp

            opts: Dict[str, Any] = {
                "quiet": True,
                "no_warnings": True,
                "noplaylist": True,
                "format": "bestaudio/best",
                "outtmpl": audio_tmpl,
                "max_filesize": settings.max_file_size_bytes,
                "extractor_args": {
                    "youtube": {
                        "player_client": ["android_vr", "tv", "web"],
                    }
                },
            }
            with yt_dlp.YoutubeDL(opts) as ydl:
                ydl.download([url])

        try:
            await asyncio.wait_for(
                asyncio.to_thread(_download_audio),
                timeout=settings.PROCESS_TIMEOUT_SECONDS,
            )
        except Exception as exc:
            raise RuntimeError(_friendly_ytdlp_error(str(exc), adapter.name))

        audio_files = [
            p for p in job.work_dir.iterdir()
            if p.is_file() and p.name.startswith("sub_audio") and not p.name.endswith(".part")
        ]
        if not audio_files:
            raise RuntimeError("Could not download audio for subtitle generation.")

        try:
            words = await _transcribe_file_to_words(
                job,
                audio_files[0],
                model_size=model_size,
                language=language,
                words_per_cue=words_per_cue,
            )
        finally:
            for af in audio_files:
                af.unlink(missing_ok=True)

    if not words:
        raise RuntimeError("No speech or subtitles could be extracted from this video.")

    job.status = "processing"
    job.progress = 95.0
    job.message = f"Cleaning & formatting SRT ({words_per_cue} word{'s' if words_per_cue > 1 else ''} per cue)..."

    srt_content = build_srt_from_words(
        words,
        words_per_cue=words_per_cue,
        remove_sdh=remove_sdh,
        smart_split=True,
    )
    out_file = job.work_dir / "subtitles.srt"
    out_file.write_text(srt_content, encoding="utf-8")

    resolved_title = (title or "").strip() or get_cached_title(url) or "clipora_subtitles"
    download_manager.finalize_job(
        job,
        out_file,
        f"{sanitize_filename(resolved_title)}_{words_per_cue}w.srt",
        "SRT subtitles ready",
    )

