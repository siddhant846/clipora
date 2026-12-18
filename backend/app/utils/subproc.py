from __future__ import annotations

import asyncio
import subprocess
from typing import Callable, List, Optional, Tuple


async def run_command_capture(
    cmd: List[str],
    timeout: int,
) -> Tuple[int, bytes, bytes]:
    """Run a subprocess in a worker thread so it works on any Windows/Unix event loop."""

    def _exec() -> Tuple[int, bytes, bytes]:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        try:
            out, err = proc.communicate(timeout=timeout)
            return proc.returncode, out, err
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()
            raise TimeoutError(f"Command timed out after {timeout}s")

    try:
        return await asyncio.to_thread(_exec)
    except TimeoutError as exc:
        raise asyncio.TimeoutError(str(exc)) from exc


async def run_command_stream_lines(
    cmd: List[str],
    timeout: int,
    on_stdout_line: Optional[Callable[[str], None]] = None,
) -> Tuple[int, str]:
    """Stream stdout line-by-line while capturing stderr, safe on any Windows event loop."""

    def _exec() -> Tuple[int, str]:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="ignore",
        )
        stderr_chunks: list[str] = []

        def _drain_stderr() -> None:
            if proc.stderr is None:
                return
            for line in proc.stderr:
                stderr_chunks.append(line)

        import threading

        err_thread = threading.Thread(target=_drain_stderr, daemon=True)
        err_thread.start()

        timer = threading.Timer(timeout, proc.kill)
        timer.start()
        timed_out = False

        try:
            if proc.stdout is not None:
                for line in proc.stdout:
                    if on_stdout_line:
                        on_stdout_line(line.strip())
            rc = proc.wait()
        finally:
            if not timer.is_alive():
                timed_out = True
            timer.cancel()
            err_thread.join(timeout=2)

        if timed_out:
            raise TimeoutError(f"Command timed out after {timeout}s")
        return rc, "".join(stderr_chunks)

    try:
        return await asyncio.to_thread(_exec)
    except TimeoutError as exc:
        raise asyncio.TimeoutError(str(exc)) from exc

