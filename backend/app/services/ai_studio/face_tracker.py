from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List

YUNET_MODEL_PATH = Path(__file__).resolve().parent / "models" / "face_detection_yunet_2023mar.onnx"


def track_faces_timeline(
    video_path: Path,
    start_time: float,
    end_time: float,
    sample_fps: float = 2.0,
) -> Dict[str, Any]:
    """Detect and track primary speaker face across [start_time, end_time] using OpenCV YuNet."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return {
            "method": "center_fallback",
            "faces_found_ratio": 0.0,
            "keyframes": [{"t": 0.0, "x": 0.5, "y": 0.4, "detected": False}],
        }

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return {
            "method": "center_fallback",
            "faces_found_ratio": 0.0,
            "keyframes": [{"t": 0.0, "x": 0.5, "y": 0.4, "detected": False}],
        }

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    orig_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1280)
    orig_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 720)

    target_w = 320
    target_h = max(180, int(round(orig_h * (target_w / max(1, orig_w)))))

    detector = None
    method = "motion_centroid"
    if YUNET_MODEL_PATH.exists() and hasattr(cv2, "FaceDetectorYN_create"):
        try:
            detector = cv2.FaceDetectorYN_create(
                str(YUNET_MODEL_PATH), "", (target_w, target_h), 0.55, 0.3, 500
            )
            method = "yunet_neural"
        except Exception:
            detector = None

    clip_dur = max(0.5, end_time - start_time)
    step = max(0.35, 1.0 / max(0.5, sample_fps))
    max_samples = 45
    if clip_dur / step > max_samples:
        step = clip_dur / max_samples

    raw_points: List[Dict[str, Any]] = []
    prev_gray = None
    detected_count = 0

    rel_t = 0.0
    while rel_t <= clip_dur:
        abs_t = start_time + rel_t
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(abs_t * fps))
        ok, frame = cap.read()
        if not ok or frame is None:
            rel_t += step
            continue

        resized = cv2.resize(frame, (target_w, target_h))
        cx, cy = None, None
        detected = False

        if detector is not None:
            _, faces = detector.detect(resized)
            if faces is not None and len(faces) > 0:
                # Choose largest confident face
                best = max(faces, key=lambda f: float(f[2]) * float(f[3]))
                fx, fy, fw, fh = float(best[0]), float(best[1]), float(best[2]), float(best[3])
                cx = max(0.12, min(0.88, (fx + fw / 2.0) / target_w))
                cy = max(0.15, min(0.85, (fy + fh / 2.0) / target_h))
                detected = True
                detected_count += 1

        if cx is None:
            gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)
            if prev_gray is not None:
                diff = cv2.absdiff(prev_gray, gray)
                col_energy = diff.mean(axis=0)
                total_e = float(col_energy.sum())
                if total_e > 1e-2:
                    xs = np.arange(len(col_energy), dtype=np.float64)
                    cx = max(0.15, min(0.85, float((xs * col_energy).sum() / total_e) / target_w))
                    cy = 0.4
            prev_gray = gray
        else:
            prev_gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)

        if cx is None:
            cx = raw_points[-1]["x"] if raw_points else 0.5
            cy = raw_points[-1]["y"] if raw_points else 0.4

        raw_points.append({
            "t": round(rel_t, 2),
            "x": cx,
            "y": cy if cy is not None else 0.4,
            "detected": detected,
        })
        rel_t += step

    cap.release()

    if not raw_points:
        return {
            "method": method,
            "faces_found_ratio": 0.0,
            "keyframes": [{"t": 0.0, "x": 0.5, "y": 0.4, "detected": False}],
        }

    # Smooth trajectory with EMA to prevent jitter
    smoothed: List[Dict[str, Any]] = []
    ema_x = raw_points[0]["x"]
    ema_y = raw_points[0]["y"]
    for pt in raw_points:
        ema_x = 0.6 * ema_x + 0.4 * pt["x"]
        ema_y = 0.6 * ema_y + 0.4 * pt["y"]
        smoothed.append({
            "t": pt["t"],
            "x": round(ema_x, 3),
            "y": round(ema_y, 3),
            "detected": pt["detected"],
        })

    # Keep keyframes where position shifts meaningfully (up to 16 keyframes for clean FFmpeg expression)
    keyframes: List[Dict[str, Any]] = [smoothed[0]]
    for pt in smoothed[1:-1]:
        if abs(pt["x"] - keyframes[-1]["x"]) >= 0.035 and len(keyframes) < 15:
            keyframes.append(pt)
    if len(smoothed) > 1 and smoothed[-1]["t"] != keyframes[-1]["t"]:
        keyframes.append(smoothed[-1])

    ratio = round(detected_count / max(1, len(raw_points)), 2)
    return {
        "method": method,
        "faces_found_ratio": ratio,
        "keyframes": keyframes,
    }


def build_ffmpeg_dynamic_cx_expr(keyframes: List[Dict[str, Any]]) -> str:
    """Build a smooth piecewise-linear FFmpeg expression for normalized horizontal center cx(t)."""
    if not keyframes:
        return "0.5"
    if len(keyframes) == 1:
        return f"{keyframes[0]['x']:.3f}"

    expr = f"{keyframes[-1]['x']:.3f}"
    for i in range(len(keyframes) - 2, -1, -1):
        t0, x0 = float(keyframes[i]["t"]), float(keyframes[i]["x"])
        t1, x1 = float(keyframes[i + 1]["t"]), float(keyframes[i + 1]["x"])
        dt = max(0.05, t1 - t0)
        if abs(x1 - x0) < 0.005:
            seg_expr = f"{x0:.3f}"
        else:
            slope = (x1 - x0) / dt
            seg_expr = f"({x0:.3f}+({slope:.4f})*(t-{t0:.2f}))"
        expr = f"if(lt(t,{t1:.2f}),{seg_expr},{expr})"
    return expr

