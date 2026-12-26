from __future__ import annotations

import array
import json
import math
import os
import re
import urllib.request
import uuid
import wave
from pathlib import Path
from typing import TYPE_CHECKING, Any, Dict, List, Optional, Tuple

from app.config import settings
from app.services.srt_cleanup import clean_word_tokens
from app.utils.subproc import run_command_capture

if TYPE_CHECKING:
    from app.services.download_manager import JobRecord

_WHISPER_MODELS: Dict[str, Any] = {}
ALLOWED_WHISPER_MODELS = {"tiny", "base", "small", "medium"}

# Inspired by zhouxiaoka/autoclip local_fallback_slicer.py
PAUSE_BOUNDARY_SEC = 1.05
_SENTENCE_END_RE = re.compile(r"[。！？?!\.\u2026]\s*$")
_HOOK_SIGNAL_RE = re.compile(
    r"[?？!！]|\d+(?:[%％万亿kKmMbB]|x|X|min|sec|hr|year|days?)?"
    r"|\b(?:actually|however|secret|key|why|how|never|always|important|truth|lesson|mistake|stop|watch|crazy|insane|literally)\b",
    re.IGNORECASE,
)

STOP_WORDS = {
    "the", "and", "for", "that", "this", "with", "you", "your", "are", "was", "were",
    "have", "has", "had", "not", "but", "what", "all", "can", "will", "just", "from",
    "they", "their", "them", "about", "like", "know", "going", "really", "very", "there",
    "here", "when", "where", "who", "which", "would", "could", "should", "been", "into",
    "more", "some", "than", "then", "also", "only", "even", "because", "through", "over",
    "out", "our", "one", "two", "get", "got", "make", "made", "want", "need", "think",
    "thing", "things", "yeah", "okay", "right", "gonna", "wanna", "its", "it's", "dont",
    "don't", "didn't", "that's", "you're", "we're", "i'm",
}

CATEGORY_KEYWORDS = {
    "Funny / High-Energy": {"laugh", "funny", "hilarious", "crazy", "insane", "wait", "what", "lol", "omg", "joke", "wild"},
    "Motivational": {"never", "believe", "success", "dream", "focus", "grind", "work", "mindset", "win", "possible", "goal"},
    "Emotional": {"love", "heart", "feel", "cry", "story", "remember", "family", "life", "grateful", "pain", "proud"},
    "Informative": {"how", "why", "secret", "tip", "step", "trick", "learn", "tutorial", "mistake", "reason", "fact", "guide"},
    "Opinion / Hot Take": {"actually", "unpopular", "truth", "wrong", "everyone", "nobody", "stop", "myth", "reality"},
}

HOOK_WORDS = {"why", "how", "secret", "stop", "never", "mistake", "wait", "actually", "truth", "best", "worst", "watch"}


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


def _classify_and_score(
    text: str,
    start: float,
    end: float,
    energies: List[float],
) -> Tuple[str, int, str, Dict[str, int]]:
    """Multi-signal deterministic scorer inspired by AutoClip's local_fallback_slicer.py.

    Returns (category, predicted_score, reason, score_breakdown).
    Scores are predictions based on audio/text cues, NOT actual view counts.
    """
    words = re.findall(r"[A-Za-z0-9']+", text.lower())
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

    reasons: List[str] = []

    # 1. Hook strength (0..100)
    opening_text = text[:120]
    opening_words = set(words[:14])
    hook_hits = len(_HOOK_SIGNAL_RE.findall(opening_text))
    hook_score = 46
    if "?" in opening_text:
        hook_score += 22
        reasons.append("Strong question hook")
    if opening_words & HOOK_WORDS:
        hook_score += 18
        reasons.append("Curiosity/action opener")
    hook_score += min(16, hook_hits * 5)
    hook_score = max(25, min(98, hook_score))

    # 2. Speech pacing (0..100) — ideal short-form zone: 2.0 - 3.6 words/sec
    if 2.0 <= wps <= 3.6:
        pacing_score = 92
        reasons.append("Engaging speech pace")
    elif 1.5 <= wps <= 4.3:
        pacing_score = 76
    elif wps > 0.9:
        pacing_score = 58
    else:
        pacing_score = 38

    # 3. Audio energy dynamics (0..100)
    s_idx = max(0, int(start))
    e_idx = min(len(energies), int(math.ceil(end)))
    energy_score = 55
    if e_idx > s_idx:
        slice_e = energies[s_idx:e_idx]
        avg_e = sum(slice_e) / len(slice_e)
        max_e = max(slice_e)
        dynamic_range = max_e - avg_e
        energy_score = int(round(min(98, max(32, 42 + avg_e * 38 + dynamic_range * 52))))
        if dynamic_range > 0.25 or avg_e > 0.35:
            reasons.append("High vocal energy peaks")

    # 4. Completeness / duration sweet spot (0..100)
    completeness_score = 52
    if 18 <= duration <= 45:
        completeness_score += 28
    elif 12 <= duration <= 60:
        completeness_score += 18
    else:
        completeness_score += 8
    if _SENTENCE_END_RE.search(text.strip()):
        completeness_score += 14
        reasons.append("Clean sentence ending")
    completeness_score = max(30, min(98, completeness_score))

    weighted = (
        hook_score * 0.34
        + pacing_score * 0.22
        + energy_score * 0.24
        + completeness_score * 0.20
    )
    final_score = max(40, min(96, int(round(weighted))))
    reason_text = " • ".join(reasons) if reasons else "Coherent self-contained segment"
    breakdown = {
        "hook": int(hook_score),
        "pacing": int(pacing_score),
        "energy": int(energy_score),
        "completeness": int(completeness_score),
    }
    return best_cat, final_score, reason_text, breakdown


def _make_clip_title(text: str, category: str) -> str:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return f"{category} Highlight"
    # Prefer the first punchy sentence if short enough
    first_sent = re.split(r"(?<=[.!?])\s+", cleaned)[0].strip()
    if 3 <= len(first_sent.split()) <= 10:
        return first_sent.rstrip(",.;:")
    words = cleaned.split(" ")
    snippet = " ".join(words[:7]).rstrip(",.;:!?")
    return f"{snippet}..." if len(words) > 7 else snippet


def _generate_hashtags(text: str, category: str) -> List[str]:
    """Deterministic hashtag extractor for ready-to-post Shorts copy."""
    freq: Dict[str, int] = {}
    for w in re.findall(r"[A-Za-z][A-Za-z0-9]{2,}", text.lower()):
        if w in STOP_WORDS or len(w) < 4:
            continue
        freq[w] = freq.get(w, 0) + 1
    top_words = [w for w, _ in sorted(freq.items(), key=lambda kv: (-kv[1], kv[0]))[:3]]

    cat_tag_map = {
        "Funny / High-Energy": "viral",
        "Motivational": "motivation",
        "Emotional": "storytime",
        "Informative": "tips",
        "Opinion / Hot Take": "hottake",
        "Key Insight": "insights",
    }
    tags = [f"#{w}" for w in top_words]
    cat_tag = f"#{cat_tag_map.get(category, 'highlights')}"
    for base_tag in (cat_tag, "#shorts", "#reels"):
        if base_tag not in tags:
            tags.append(base_tag)
    return tags[:6]


def _make_social_description(text: str, category: str, hashtags: List[str]) -> str:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return f"{category} highlight clip. {' '.join(hashtags)}"
    snippet = cleaned[:150].rsplit(" ", 1)[0] if len(cleaned) > 150 else cleaned
    if len(cleaned) > 150:
        snippet = snippet.rstrip(",.;:") + "..."
    return f"{snippet}\n\n{' '.join(hashtags)}"


def _refine_clips_with_byok_llm(
    clips: List[Dict[str, Any]],
    api_key: str,
    base_url: Optional[str] = None,
    model: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Optional AutoClip-style BYOK OpenAI-compatible LLM pass for hook titles, tags & scoring.

    Gracefully returns unmodified clips on any error or timeout so the pipeline never breaks.
    """
    if not clips or not api_key.strip():
        return clips

    endpoint = (base_url or "https://api.openai.com/v1").rstrip("/")
    if not endpoint.endswith("/chat/completions"):
        endpoint = f"{endpoint}/chat/completions"
    chosen_model = (model or "gpt-4o-mini").strip()

    compact_items = [
        {
            "id": c["id"],
            "duration": c["duration"],
            "category": c["category"],
            "transcript": c["transcript"][:600],
        }
        for c in clips[:10]
    ]

    system_prompt = (
        "You are a senior short-form video editor (YouTube Shorts, Reels, TikTok). "
        "For each clip transcript, return a JSON object with key 'clips' containing a list of objects: "
        "{id, hook_title (max 8 words, curiosity-driven), description (1 punchy sentence), "
        "hashtags (array of 4-5 #tags), category, engagement_score (integer 45-96), reason (short phrase)}. "
        "Respond with valid JSON only."
    )

    body = json.dumps({
        "model": chosen_model,
        "temperature": 0.4,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": json.dumps(compact_items, ensure_ascii=False)},
        ],
    }).encode("utf-8")

    req = urllib.request.Request(
        endpoint,
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key.strip()}",
            "User-Agent": "clipora-ai-studio/1.0",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        content = payload["choices"][0]["message"]["content"]
        parsed = json.loads(content)
        updates = parsed.get("clips") if isinstance(parsed, dict) else parsed
        if not isinstance(updates, list):
            return clips

        by_id = {str(item.get("id")): item for item in updates if isinstance(item, dict)}
        for clip in clips:
            upd = by_id.get(clip["id"])
            if not upd:
                continue
            if isinstance(upd.get("hook_title"), str) and upd["hook_title"].strip():
                clip["hook_title"] = upd["hook_title"].strip()[:80]
                clip["title"] = clip["hook_title"]
            if isinstance(upd.get("description"), str) and upd["description"].strip():
                tags = upd.get("hashtags") if isinstance(upd.get("hashtags"), list) else clip["hashtags"]
                clean_tags = [t if str(t).startswith("#") else f"#{t}" for t in tags if str(t).strip()][:6]
                clip["hashtags"] = clean_tags or clip["hashtags"]
                clip["description"] = f"{upd['description'].strip()}\n\n{' '.join(clip['hashtags'])}"
            if isinstance(upd.get("category"), str) and upd["category"].strip():
                clip["category"] = upd["category"].strip()[:40]
            if isinstance(upd.get("reason"), str) and upd["reason"].strip():
                clip["reason"] = upd["reason"].strip()[:120]
            if isinstance(upd.get("engagement_score"), (int, float)):
                clip["engagement_score"] = max(40, min(96, int(round(upd["engagement_score"]))))
            clip["score_source"] = "byok_llm"
    except Exception:
        # Silently fall back to deterministic local scoring
        return clips

    return clips


def _build_clip_record(
    bucket_start: float,
    bucket_end: float,
    bucket_texts: List[str],
    bucket_words: List[Dict[str, Any]],
    energies: List[float],
) -> Dict[str, Any]:
    full_text = re.sub(r"\s+", " ", " ".join(bucket_texts)).strip()
    cat, score, reason, breakdown = _classify_and_score(full_text, bucket_start, bucket_end, energies)
    title = _make_clip_title(full_text, cat)
    hashtags = _generate_hashtags(full_text, cat)
    description = _make_social_description(full_text, cat, hashtags)
    cleaned_words = clean_word_tokens(bucket_words) if bucket_words else []
    return {
        "id": uuid.uuid4().hex[:10],
        "title": title,
        "hook_title": title,
        "description": description,
        "hashtags": hashtags,
        "start_time": round(bucket_start, 2),
        "end_time": round(bucket_end, 2),
        "duration": round(bucket_end - bucket_start, 2),
        "category": cat,
        "engagement_score": score,
        "score_breakdown": breakdown,
        "score_source": "local_heuristic",
        "reason": reason,
        "transcript": full_text,
        "words": cleaned_words,
    }


async def analyze_video_for_clips(
    video_path: Path,
    work_dir: Path,
    min_clip_sec: float = 15.0,
    max_clip_sec: float = 55.0,
    min_score: int = 0,
    max_clips: int = 12,
    llm_api_key: Optional[str] = None,
    llm_base_url: Optional[str] = None,
    llm_model: Optional[str] = None,
    job: Optional["JobRecord"] = None,
) -> Dict[str, Any]:
    """Extract audio, run Whisper + AutoClip-style boundary/scoring pipeline, and return scored clips."""
    import asyncio

    wav_path = work_dir / "ai_audio.wav"
    if job:
        job.progress = 48.0
        job.message = "Extracting & normalizing audio track for AI analysis..."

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
        raise RuntimeError(
            f"Could not extract audio for AI analysis: {err.decode('utf-8', errors='ignore')[-200:]}"
        )

    energies = _compute_audio_energy_per_sec(wav_path)
    total_duration = float(len(energies)) if energies else 0.0

    if job:
        job.progress = 55.0
        job.message = "Loading Whisper speech model..."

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
                pct = 55.0 + min(36.0, (float(s.end) / max(1.0, dur_ref)) * 36.0)
                job.progress = round(pct, 1)
                job.message = f"Transcribing speech ({int(s.end)}s / {int(dur_ref)}s)..."
        return parsed_segs, getattr(info, "language", "en"), dur_ref

    segments, language, detected_dur = await asyncio.to_thread(_transcribe)
    if detected_dur > total_duration:
        total_duration = detected_dur

    clips: List[Dict[str, Any]] = []
    min_len = max(5.0, float(min_clip_sec))
    max_len = max(min_len + 5.0, float(max_clip_sec))

    if segments:
        bucket_start: Optional[float] = None
        bucket_end: float = 0.0
        bucket_texts: List[str] = []
        bucket_words: List[Dict[str, Any]] = []

        for idx, seg in enumerate(segments):
            if bucket_start is None:
                bucket_start = seg["start"]
            bucket_end = seg["end"]
            if seg["text"]:
                bucket_texts.append(seg["text"])
            bucket_words.extend(seg["words"])

            span = bucket_end - bucket_start
            ends_sentence = bool(_SENTENCE_END_RE.search(seg["text"]))
            next_gap = (
                segments[idx + 1]["start"] - bucket_end
                if idx + 1 < len(segments)
                else 99.0
            )
            natural_pause = next_gap >= PAUSE_BOUNDARY_SEC

            if (span >= min_len and (ends_sentence or natural_pause)) or span >= max_len:
                clips.append(
                    _build_clip_record(bucket_start, bucket_end, bucket_texts, bucket_words, energies)
                )
                bucket_start = None
                bucket_texts = []
                bucket_words = []

        # Remainder segment if >= 6s
        if bucket_start is not None and (bucket_end - bucket_start) >= min(6.0, min_len):
            clips.append(
                _build_clip_record(bucket_start, bucket_end, bucket_texts, bucket_words, energies)
            )

    # "Never Come Home Empty-Handed" fallback (from AutoClip) for music/visual videos
    if not clips and total_duration >= 5.0:
        win = min(max_len, max(min_len, 25.0), total_duration)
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
        hashtags = ["#highlight", "#viral", "#shorts", "#reels"]
        clips.append({
            "id": uuid.uuid4().hex[:10],
            "title": "Peak Audio Energy Highlight",
            "hook_title": "Peak Audio Energy Highlight",
            "description": "Peak energy moment detected from audio dynamics.\n\n" + " ".join(hashtags),
            "hashtags": hashtags,
            "start_time": round(best_start, 2),
            "end_time": round(end_t, 2),
            "duration": round(end_t - best_start, 2),
            "category": "Funny / High-Energy",
            "engagement_score": 68,
            "score_breakdown": {"hook": 60, "pacing": 65, "energy": 88, "completeness": 60},
            "score_source": "local_heuristic",
            "reason": "Highest audio energy window (minimal speech detected)",
            "transcript": "",
            "words": [],
        })

    # Optional BYOK LLM refinement pass
    if llm_api_key and llm_api_key.strip() and clips:
        if job:
            job.progress = 94.0
            job.message = "Refining hook titles & engagement scores with your AI key..."
        clips = await asyncio.to_thread(
            _refine_clips_with_byok_llm, clips, llm_api_key, llm_base_url, llm_model
        )

    clips.sort(key=lambda c: c["engagement_score"], reverse=True)

    # Apply min_score threshold, keeping top clip so user never gets empty screen
    if min_score > 0 and clips:
        filtered = [c for c in clips if c["engagement_score"] >= min_score]
        clips = filtered if filtered else clips[:1]

    cap = max(1, min(20, int(max_clips)))
    return {
        "duration": round(total_duration, 2),
        "language": language,
        "score_disclaimer": "AI engagement scores are predictions based on audio, pacing, and text cues — not actual view counts or verified virality.",
        "clips": clips[:cap],
    }
