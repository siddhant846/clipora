from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Dict, List

IMPORTANT_WORDS = {
    "why", "how", "what", "secret", "truth", "never", "always", "stop", "watch",
    "best", "worst", "free", "fast", "easy", "hard", "mistake", "million", "billion",
    "thousand", "hundred", "money", "success", "fail", "hack", "tip", "trick",
    "actually", "literally", "crazy", "insane", "important", "must", "need",
}


def is_important_word(word: str) -> bool:
    clean = re.sub(r"[^a-zA-Z0-9%$]", "", word).lower()
    if not clean:
        return False
    if any(ch.isdigit() for ch in clean) or "%" in word or "$" in word:
        return True
    return clean in IMPORTANT_WORDS


def _hex_to_ass_color(hex_color: str, alpha: str = "00") -> str:
    """Convert #RRGGBB to ASS &HAABBGGRR format."""
    cleaned = (hex_color or "#FFFFFF").strip().lstrip("#")
    if len(cleaned) != 6:
        cleaned = "FFFFFF"
    rr, gg, bb = cleaned[0:2], cleaned[2:4], cleaned[4:6]
    return f"&H{alpha}{bb.upper()}{gg.upper()}{rr.upper()}"


def _ass_time(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    cs = int(round((sec - int(sec)) * 100))
    if cs >= 100:
        cs = 99
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def build_ass_subtitles(
    words: List[Dict[str, Any]],
    clip_start: float,
    output_path: Path,
    style: str = "ae_impact",
    animation_mode: str = "impact",
    emphasize_keywords: bool = True,
    font_family: str = "Arial",
    primary_color: str = "#FFFFFF",
    highlight_color: str = "#26D9C3",
    position: str = "bottom",
    fallback_text: str = "",
    clip_duration: float = 15.0,
) -> Path:
    """Generate an ASS subtitle file with After Effects-style kinetic word animations."""
    alignment = 2  # bottom center
    margin_v = 240
    if position == "center":
        alignment = 5
        margin_v = 40
    elif position == "top":
        alignment = 8
        margin_v = 200

    primary_ass = _hex_to_ass_color(primary_color)
    highlight_ass = _hex_to_ass_color(highlight_color)

    is_uppercase = style in ("ae_impact", "bold_pop", "ae_creator")
    font_size = 70 if style in ("ae_impact", "bold_pop") else 62
    outline = 5 if style in ("ae_impact", "bold_pop", "neon_glow", "ae_smooth") else 3
    shadow = 6 if style in ("ae_impact", "ae_smooth", "neon_glow") else 2
    border_style = 3 if style == "boxed" else 1
    back_color = "&HAA000000" if style == "boxed" else "&H90000000"
    outline_color = highlight_ass if style in ("neon_glow", "ae_smooth") else "&H00000000"
    blur_val = "2" if style in ("ae_smooth", "neon_glow") else "0.5"

    header = f"""[Script Info]
Title: Clipora AI Captions (AE Style)
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{font_family},{font_size},{primary_ass},{highlight_ass},{outline_color},{back_color},-1,0,0,0,100,100,1,0,{border_style},{outline},{shadow},{alignment},60,60,{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""

    events: List[str] = []

    rel_words = []
    for w in words:
        ws = float(w.get("start", 0)) - clip_start
        we = float(w.get("end", 0)) - clip_start
        raw_txt = str(w.get("word", "")).strip()
        if raw_txt and we > 0 and ws < clip_duration:
            rel_words.append({
                "word": raw_txt.upper() if is_uppercase else raw_txt,
                "important": emphasize_keywords and is_important_word(raw_txt),
                "start": max(0.0, ws),
                "end": min(clip_duration, max(ws + 0.12, we)),
            })

    if rel_words:
        chunk_size = 3 if style in ("ae_impact", "bold_pop", "ae_creator") else 4
        for i in range(0, len(rel_words), chunk_size):
            chunk = rel_words[i : i + chunk_size]
            for active_idx, active_w in enumerate(chunk):
                seg_start = active_w["start"]
                seg_end = (
                    chunk[active_idx + 1]["start"]
                    if active_idx + 1 < len(chunk)
                    else active_w["end"]
                )
                if seg_end <= seg_start:
                    seg_end = seg_start + 0.14

                parts = []
                for idx, item in enumerate(chunk):
                    safe_word = item["word"].replace("{", "").replace("}", "")
                    if idx == active_idx:
                        if animation_mode == "smooth":
                            # Smooth AE ease-in + soft glow
                            tag = (
                                f"{{\\c{highlight_ass}\\blur{blur_val}"
                                f"\\fscx90\\fscy90\\t(0,110,\\fscx108\\fscy108)}}"
                                f"{safe_word}"
                                f"{{\\fscx100\\fscy100\\c{primary_ass}\\blur0}}"
                            )
                        else:
                            # Punchy AE Impact overshoot pop
                            pop_scale = 126 if item["important"] else 118
                            tag = (
                                f"{{\\c{highlight_ass}\\blur{blur_val}"
                                f"\\fscx{pop_scale}\\fscy{pop_scale}\\t(0,85,\\fscx106\\fscy106)}}"
                                f"{safe_word}"
                                f"{{\\fscx100\\fscy100\\c{primary_ass}\\blur0}}"
                            )
                        parts.append(tag)
                    elif item["important"] and style == "ae_creator":
                        parts.append(f"{{\\i1\\c{highlight_ass}}}{safe_word}{{\\i0\\c{primary_ass}}}")
                    else:
                        parts.append(safe_word)

                line_prefix = "{\\fad(55,0)}" if (active_idx == 0 and animation_mode == "smooth") else ""
                line_text = line_prefix + " ".join(parts)
                events.append(
                    f"Dialogue: 0,{_ass_time(seg_start)},{_ass_time(seg_end)},Default,,0,0,0,,{line_text}"
                )
    elif fallback_text.strip():
        safe = fallback_text.strip().replace("\n", " ")
        if is_uppercase:
            safe = safe.upper()
        events.append(
            f"Dialogue: 0,{_ass_time(0)},{_ass_time(clip_duration)},Default,,0,0,0,,{safe}"
        )

    output_path.write_text(header + "\n".join(events) + "\n", encoding="utf-8")
    return output_path
