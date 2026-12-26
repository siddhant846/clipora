from __future__ import annotations

import re
from typing import Any, Dict, List, Set

# SDH (hearing-impaired / sound effect) keyword list inspired by Blue-B/Cueaxis srt-cleanup.js
SDH_KEYWORDS = (
    "music", "song", "melody", "theme", "jingle", "applause", "clapping", "clap",
    "cheering", "cheer", "laughter", "laugh", "laughing", "chuckles", "chuckling",
    "giggling", "giggles", "sobbing", "sob", "crying", "cries", "sigh", "sighs",
    "sighing", "groan", "groans", "grunt", "gasp", "scream", "screaming", "whisper",
    "whispering", "humming", "whistling", "cough", "coughs", "coughing", "sneeze",
    "yawn", "sniffle", "knock", "knocking", "doorbell", "ringing", "beep", "beeping",
    "alarm", "siren", "horn", "engine", "crash", "explosion", "thunder", "rain",
    "wind", "whoosh", "splash", "birds", "chirping", "barking", "footsteps", "static",
    "crowd", "audience", "noise", "sound", "sounds", "sfx",
    "music playing", "upbeat music", "dramatic music", "sad music", "soft music",
    "loud music", "rock music", "jazz music", "classical music",
)

_SDH_PATTERN = re.compile(
    r"^\s*[\[\(]\s*(?:" + "|".join(re.escape(k) for k in SDH_KEYWORDS) + r")\s*[\]\)]\s*$",
    re.IGNORECASE,
)
_PURE_SYMBOL_RE = re.compile(r"^[\s♪♫♩♬✦★•\-_>=<]+$")
_SPEAKER_PREFIX_RE = re.compile(r"^\s*(?:&gt;|>){2,}\s*")
_NON_ALNUM_RE = re.compile(r"[^\w]+", re.UNICODE)
_SENTENCE_END_RE = re.compile(r"[.!?।？！…]+[\"'\)\]]*$")
_HELD_VOCAL_RE = re.compile(r"^([a-zA-Z])\1{3,}h*$", re.IGNORECASE)


def _normalize_text(text: str) -> str:
    return _NON_ALNUM_RE.sub("", text.lower())


def _bigram_set(text: str) -> Set[str]:
    if len(text) < 2:
        return {text} if text else set()
    return {text[i : i + 2] for i in range(len(text) - 1)}


def cue_text_similarity(a: str, b: str) -> float:
    """Normalized bigram Dice similarity (inspired by Blue-B/Cueaxis srt-cues.js)."""
    if a == b:
        return 1.0
    na = _normalize_text(a)
    nb = _normalize_text(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if min(len(na), len(nb)) >= 4:
        shorter, longer = (na, nb) if len(na) <= len(nb) else (nb, na)
        if shorter in longer and (len(shorter) / len(longer)) >= 0.75:
            return 1.0
    ga = _bigram_set(na)
    gb = _bigram_set(nb)
    inter = len(ga & gb)
    return (2.0 * inter) / max(1, len(ga) + len(gb))


def clean_word_tokens(
    words: List[Dict[str, Any]],
    remove_sdh: bool = True,
    remove_speaker_tags: bool = True,
) -> List[Dict[str, Any]]:
    """Clean Whisper/VTT word tokens using Cueaxis-inspired filtering and timing repair."""
    cleaned: List[Dict[str, Any]] = []

    for w in words:
        raw = str(w.get("word", "")).strip()
        if not raw:
            continue

        if remove_speaker_tags:
            raw = _SPEAKER_PREFIX_RE.sub("", raw).strip()
        if not raw:
            continue

        if remove_sdh:
            if _PURE_SYMBOL_RE.match(raw) or _SDH_PATTERN.match(raw):
                continue
            if _HELD_VOCAL_RE.match(raw):
                continue

        try:
            start = max(0.0, float(w.get("start", 0.0)))
            end = max(start + 0.05, float(w.get("end", start + 0.2)))
        except (TypeError, ValueError):
            continue

        # Cap abnormally stretched single words across silences
        if end - start > 1.8:
            end = start + 1.8

        # Drop exact immediate duplicate word hallucinations within 0.35s
        if cleaned:
            prev = cleaned[-1]
            if (
                _normalize_text(raw)
                and _normalize_text(raw) == _normalize_text(prev["word"])
                and abs(start - prev["end"]) < 0.35
                and (start - prev["start"]) < 0.45
            ):
                continue

        cleaned.append({"word": raw, "start": start, "end": end})

    return cleaned


def group_words_into_cues(
    words: List[Dict[str, Any]],
    words_per_cue: int = 2,
    offset: float = 0.0,
    pause_break_sec: float = 0.45,
    min_cue_duration: float = 0.18,
    remove_sdh: bool = True,
    remove_speaker_tags: bool = True,
) -> List[Dict[str, Any]]:
    """Group word tokens into natural, monotonic, non-overlapping SRT cues.

    Inspired by Blue-B/Cueaxis word-cues.js and srt-cues.js:
    - Respects requested words_per_cue (1, 2, or 3)
    - Breaks early on natural pauses (>= 0.45s) or sentence-ending punctuation
    - Repairs overlapping timestamps so no two SRT blocks ever collide
    - Deduplicates near-identical consecutive cues (bigram Dice >= 0.9)
    """
    max_words = max(1, min(3, int(words_per_cue)))
    cleaned = clean_word_tokens(
        words,
        remove_sdh=remove_sdh,
        remove_speaker_tags=remove_speaker_tags,
    )
    if not cleaned:
        return []

    raw_groups: List[List[Dict[str, Any]]] = []
    current: List[Dict[str, Any]] = []

    for item in cleaned:
        if current:
            prev = current[-1]
            gap = item["start"] - prev["end"]
            sentence_ended = bool(_SENTENCE_END_RE.search(prev["word"]))
            if len(current) >= max_words or gap >= pause_break_sec or sentence_ended:
                raw_groups.append(current)
                current = []
        current.append(item)

    if current:
        raw_groups.append(current)

    cues: List[Dict[str, Any]] = []
    for grp in raw_groups:
        text = " ".join(x["word"] for x in grp).strip()
        if not text:
            continue

        start = max(0.0, grp[0]["start"] - offset)
        end = max(start + min_cue_duration, grp[-1]["end"] - offset)

        # Deduplicate near-identical consecutive cues within 1.5s (Cueaxis Dice >= 0.9)
        if cues:
            prev_cue = cues[-1]
            if (start - prev_cue["end"]) <= 1.5 and cue_text_similarity(prev_cue["text"], text) >= 0.9:
                # Keep the longer / cleaner wording
                if len(text) > len(prev_cue["text"]):
                    prev_cue["text"] = text
                prev_cue["end"] = max(prev_cue["end"], end)
                continue

            # Prevent timestamp overlap: trim previous cue's end slightly before new start
            if start < prev_cue["end"]:
                if prev_cue["end"] - prev_cue["start"] > min_cue_duration:
                    prev_cue["end"] = max(prev_cue["start"] + 0.08, start - 0.01)
                start = max(start, prev_cue["end"])
                if end <= start:
                    end = start + min_cue_duration

        cues.append({
            "start": round(start, 3),
            "end": round(end, 3),
            "text": text,
        })

    return cues
