#!/usr/bin/env python3
"""Measure the running time of every CSW video once and cache it.

ffprobe only reads the MP4 header over HTTP range requests, so a multi-hour
VOD takes a second or two. Results go to data/video_durations.json
({source URL: seconds}); the Videos page shows them as thumbnail badges.
Only sources without a cached value are probed; failures never break a build.
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SOURCE = re.compile(r'<(?:source|video)\b[^>]*\bsrc="(https?://[^"]+\.(?:mp4|webm|mov|m4v))"', re.I)


def video_sources(repo: Path):
    notes = repo / "src/site/notes"
    files = [notes / "highlights.md", *sorted((notes / "Events").glob("*.md"))]
    found = []
    for path in files:
        if path.exists():
            found += SOURCE.findall(path.read_text(encoding="utf-8"))
    return list(dict.fromkeys(found))


def probe(ffprobe: str, url: str):
    result = subprocess.run(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", url],
        capture_output=True, text=True, timeout=120,
    )
    value = result.stdout.strip().splitlines()[0] if result.stdout.strip() else ""
    return round(float(value), 1) if result.returncode == 0 and re.fullmatch(r"\d+(?:\.\d+)?", value) else None


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo", type=Path, default=Path("."))
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    repo = args.repo.resolve()
    cache_path = repo / "data/video_durations.json"
    cache = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}
    ffprobe = shutil.which("ffprobe") or ("/opt/homebrew/bin/ffprobe" if Path("/opt/homebrew/bin/ffprobe").exists() else None)
    sources = video_sources(repo)
    missing = [url for url in sources if url not in cache]
    if missing and not ffprobe:
        print("Videolaengen: ffprobe nicht gefunden, uebersprungen", file=sys.stderr)
        return 0
    measured = 0
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        for url, seconds in zip(missing, pool.map(lambda u: probe(ffprobe, u), missing)):
            if seconds:
                cache[url] = seconds
                measured += 1
            else:
                print(f"  keine Laenge: {url}", file=sys.stderr)
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(dict(sorted(cache.items())), indent=1) + "\n", encoding="utf-8")
    print(f"Videolaengen: {measured} neu gemessen, {len(cache)} bekannt, {len(sources)} Videos auf der Seite.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
