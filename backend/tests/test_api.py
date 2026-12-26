from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.platform_detector import detect_platform, list_platforms
from app.utils.security import sanitize_filename, validate_url
from app.utils.time_utils import format_hhmmss, validate_trim_range

client = TestClient(app)


def test_health():
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_platforms_matrix():
    res = client.get("/api/platforms")
    assert res.status_code == 200
    data = res.json()
    assert len(data) == 11
    ids = {p["id"] for p in data}
    assert {"youtube", "instagram", "facebook", "tiktok", "twitter", "reddit", "pinterest", "vimeo", "dailymotion", "linkedin", "snapchat"} == ids


def test_ssrf_blocks_local_urls():
    from fastapi import HTTPException

    for bad_url in [
        "http://127.0.0.1/test",
        "http://localhost:8000/secret",
        "http://192.168.1.1/admin",
        "http://169.254.169.254/latest/meta-data/",
        "file:///etc/passwd",
        "ftp://example.com/video.mp4",
    ]:
        with pytest.raises(HTTPException):
            validate_url(bad_url)


def test_platform_detection():
    assert detect_platform("https://www.youtube.com/watch?v=dQw4w9WgXcQ").id == "youtube"
    assert detect_platform("https://youtu.be/dQw4w9WgXcQ").id == "youtube"
    assert detect_platform("https://x.com/user/status/123").id == "twitter"
    assert detect_platform("https://vimeo.com/123456").id == "vimeo"
    assert detect_platform("https://www.reddit.com/r/videos/comments/abc").id == "reddit"
    assert detect_platform("https://www.linkedin.com/feed/update/123").status == "coming_soon"


def test_coming_soon_platform_rejected_cleanly():
    res = client.post("/api/analyze", json={"url": "https://www.linkedin.com/posts/test_123"})
    assert res.status_code == 422
    assert "LinkedIn" in res.json()["detail"]


def test_trim_range_validation():
    from fastapi import HTTPException

    assert validate_trim_range(10, 25, duration=60) == 15
    assert format_hhmmss(135.5) == "00:02:15.500"

    with pytest.raises(HTTPException):
        validate_trim_range(30, 10, duration=60)
    with pytest.raises(HTTPException):
        validate_trim_range(-1, 10, duration=60)


def test_sanitize_filename():
    cleaned = sanitize_filename("../../etc/passwd")
    assert "/" not in cleaned and ".." not in cleaned
    assert cleaned == "etc passwd"
    assert sanitize_filename("My Cool Video! (1080p)") == "My Cool Video 1080p"


def test_convert_endpoint_with_real_ffmpeg(tmp_path):
    import subprocess
    import time

    sample_mp4 = tmp_path / "sample.mp4"
    subprocess.run(
        [
            "ffmpeg", "-y",
            "-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=15",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
            "-c:v", "libx264", "-c:a", "aac", "-shortest",
            str(sample_mp4),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    with TestClient(app) as tc:
        with sample_mp4.open("rb") as f:
            res = tc.post(
                "/api/convert",
                files={"file": ("sample.mp4", f, "video/mp4")},
                data={"target_format": "mp3"},
            )
        assert res.status_code == 200
        job_id = res.json()["job_id"]

        for _ in range(30):
            st = tc.get(f"/api/status/{job_id}").json()
            if st["status"] == "completed":
                dl = tc.get(st["download_url"])
                assert dl.status_code == 200
                assert len(dl.content) > 1000
                return
            if st["status"] == "failed":
                pytest.fail(f"Conversion failed: {st.get('error')}")
            time.sleep(0.3)
        pytest.fail("Timed out waiting for conversion job")


def test_settings_download_path(tmp_path):
    # System directory must be rejected
    bad = client.post("/api/settings", json={"download_path": "C:\\Windows"})
    assert bad.status_code == 400

    # Valid multiple folders should succeed
    dir1 = tmp_path / "clipora_videos"
    dir2 = tmp_path / "clipora_shorts"
    ok = client.post(
        "/api/settings",
        json={
            "download_paths": [str(dir1), str(dir2)],
            "active_download_path": str(dir2),
        },
    )
    assert ok.status_code == 200
    data = ok.json()
    assert dir1.exists() and dir2.exists()
    assert len(data["download_paths"]) == 2
    assert data["active_download_path"] == str(dir2)

    # Reset to browser default and clear list
    reset = client.post(
        "/api/settings",
        json={"download_paths": [], "active_download_path": None},
    )
    assert reset.status_code == 200
    assert reset.json()["download_path"] is None
    assert reset.json()["download_paths"] == []


def test_ai_captions_and_vertical_short_render(tmp_path):
    import asyncio
    import subprocess
    from app.services.ai_studio.shorts_generator import process_viral_short
    from app.services.download_manager import download_manager

    sample_mp4 = tmp_path / "wide_input.mp4"
    subprocess.run(
        [
            "ffmpeg", "-y",
            "-f", "lavfi", "-i", "testsrc=duration=4:size=640x360:rate=15",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=4",
            "-c:v", "libx264", "-c:a", "aac", "-shortest",
            str(sample_mp4),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    job = download_manager.create_job("Test short")
    words = [
        {"word": "Hello", "start": 0.2, "end": 0.8},
        {"word": "Clipora", "start": 0.9, "end": 1.6},
        {"word": "Studio", "start": 1.7, "end": 2.5},
    ]
    asyncio.run(
        process_viral_short(
            job=job,
            source_video=sample_mp4,
            start_time=0.0,
            end_time=3.0,
            layout="auto_reframe",
            captions_enabled=True,
            caption_style="ae_impact",
            animation_mode="impact",
            emphasize_keywords=True,
            font_family="Arial",
            primary_color="#FFFFFF",
            highlight_color="#26D9C3",
            position="bottom",
            words=words,
            transcript="Hello Clipora Studio",
            clip_title="Test Short",
        )
    )
    assert job.status == "completed"
    assert job.output_path is not None and job.output_path.exists()
    assert (job.work_dir / "captions.ass").exists()


def test_srt_generation_1_2_3_words():
    from app.services.subtitle_service import (
        build_srt_from_words,
        format_srt_timestamp,
        parse_json3_to_words,
        parse_vtt_to_words,
    )

    assert format_srt_timestamp(3661.25) == "01:01:01,250"

    sample_words = [
        {"word": "One", "start": 0.0, "end": 0.4},
        {"word": "two", "start": 0.4, "end": 0.8},
        {"word": "three", "start": 0.8, "end": 1.2},
        {"word": "four", "start": 1.2, "end": 1.6},
    ]

    srt_1 = build_srt_from_words(sample_words, words_per_cue=1)
    assert srt_1.count("-->") == 4
    assert "One" in srt_1 and "four" in srt_1

    srt_2 = build_srt_from_words(sample_words, words_per_cue=2)
    assert srt_2.count("-->") == 2
    assert "One two" in srt_2 and "three four" in srt_2

    srt_3 = build_srt_from_words(sample_words, words_per_cue=3)
    assert srt_3.count("-->") == 2
    assert "One two three" in srt_3 and "\nfour" in srt_3

    vtt = """WEBVTT

00:00:00.000 --> 00:00:02.000
Hello world

00:00:02.000 --> 00:00:04.000
Hello world again
"""
    parsed_vtt = parse_vtt_to_words(vtt)
    assert [w["word"] for w in parsed_vtt] == ["Hello", "world", "again"]

    json3 = {
        "events": [
            {
                "tStartMs": 1000,
                "dDurationMs": 2000,
                "segs": [
                    {"utf8": "First ", "tOffsetMs": 0},
                    {"utf8": "second", "tOffsetMs": 500},
                ],
            }
        ]
    }
    parsed_json3 = parse_json3_to_words(json3)
    assert [w["word"] for w in parsed_json3] == ["First", "second"]
    assert parsed_json3[0]["start"] == pytest.approx(1.0)
    assert parsed_json3[1]["start"] == pytest.approx(1.5)


def test_transcribe_endpoint_validation():
    # Neither file nor url -> 400
    missing = client.post("/api/transcribe", data={"words_per_cue": "2"})
    assert missing.status_code == 400

    # Invalid words_per_cue -> 400
    bad_count = client.post("/api/transcribe", data={"words_per_cue": "5", "url": "https://vimeo.com/76979871"})
    assert bad_count.status_code == 400

    # Unsupported extension -> 400
    bad_ext = client.post(
        "/api/transcribe",
        data={"words_per_cue": "2"},
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert bad_ext.status_code == 400


def test_cueaxis_style_srt_cleanup_and_overlap_repair():
    from app.services.srt_cleanup import cue_text_similarity, group_words_into_cues

    assert cue_text_similarity("Hello world", "hello world!") == 1.0
    assert cue_text_similarity("Subscribe now", "Subscribe now.") >= 0.9

    noisy_words = [
        {"word": ">>", "start": 0.0, "end": 0.2},
        {"word": "[music]", "start": 0.1, "end": 0.5},
        {"word": "Hello", "start": 0.5, "end": 1.0},
        {"word": "Hello", "start": 0.95, "end": 1.1},  # duplicate hallucination
        {"word": "world.", "start": 1.0, "end": 1.6},
        {"word": "Now", "start": 1.5, "end": 2.0},  # overlaps previous end
        {"word": "next", "start": 2.0, "end": 2.4},
        {"word": "line", "start": 3.5, "end": 4.0},  # after >0.45s pause
    ]
    cues = group_words_into_cues(noisy_words, words_per_cue=3)
    texts = [c["text"] for c in cues]
    assert texts == ["Hello world.", "Now next", "line"]
    # Strictly non-overlapping monotonic timestamps
    for i in range(len(cues) - 1):
        assert cues[i]["end"] <= cues[i + 1]["start"]


def test_autoclip_scoring_and_cover_extraction(tmp_path):
    import subprocess
    from app.services.ai_studio.clip_finder import (
        _build_clip_record,
        _classify_and_score,
        _generate_hashtags,
    )
    from app.services.ai_studio.shorts_generator import extract_best_cover_frame

    text = "Why do 90% of creators quit early? The secret truth is consistency beats viral luck every single day."
    energies = [0.2, 0.3, 0.7, 0.8, 0.4, 0.9, 0.5, 0.6] * 4
    cat, score, reason, breakdown = _classify_and_score(text, 0.0, 22.0, energies)
    assert 40 <= score <= 96
    assert set(breakdown.keys()) == {"hook", "pacing", "energy", "completeness"}
    assert "question hook" in reason.lower() or "energy" in reason.lower()

    tags = _generate_hashtags(text, cat)
    assert "#shorts" in tags and "#reels" in tags
    assert all(t.startswith("#") for t in tags)

    rec = _build_clip_record(
        0.0,
        22.0,
        [text],
        [{"word": "Why", "start": 0.0, "end": 0.3}, {"word": "creators", "start": 0.35, "end": 0.8}],
        energies,
    )
    assert rec["hook_title"]
    assert rec["description"]
    assert rec["score_source"] == "local_heuristic"
    assert isinstance(rec["score_breakdown"], dict)

    sample_mp4 = tmp_path / "cover_src.mp4"
    subprocess.run(
        [
            "ffmpeg", "-y",
            "-f", "lavfi", "-i", "testsrc=duration=3:size=640x360:rate=15",
            "-c:v", "libx264",
            str(sample_mp4),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    out_cover = tmp_path / "cover.jpg"
    extract_best_cover_frame(sample_mp4, 0.0, 3.0, out_cover, focus_x=0.5)
    assert out_cover.exists() and out_cover.stat().st_size > 5000


def test_is_ready_16k_mono_wav(tmp_path):
    import wave
    from app.services.subtitle_service import _is_ready_16k_mono_wav

    good = tmp_path / "good.wav"
    with wave.open(str(good), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(b"\x00\x00" * 1600)
    assert _is_ready_16k_mono_wav(good) is True

    wrong_rate = tmp_path / "wrong.wav"
    with wave.open(str(wrong_rate), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(44100)
        wf.writeframes(b"\x00\x00" * 1600)
    assert _is_ready_16k_mono_wav(wrong_rate) is False
    assert _is_ready_16k_mono_wav(tmp_path / "video.mp4") is False


def test_fast_weighted_word_distribution():
    from app.services.subtitle_service import _distribute_tokens_in_segment

    words = _distribute_tokens_in_segment("I extraordinarily love this!", 0.0, 4.0)
    assert len(words) == 4
    assert words[0]["start"] == pytest.approx(0.0)
    assert words[-1]["end"] == pytest.approx(4.0)
    # Longer word gets more duration than single-letter word
    assert (words[1]["end"] - words[1]["start"]) > (words[0]["end"] - words[0]["start"])
    # Strictly monotonic & contiguous
    for i in range(len(words) - 1):
        assert words[i]["end"] == pytest.approx(words[i + 1]["start"])




