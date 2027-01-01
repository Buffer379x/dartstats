"""Puts the clips of every voice into one file the app can take them from.

    pack.py <clips> <target> [voice-language ...]

Every clip is an MP3 of its own, one after the other. `<voice>-<language>.json` says where each one
begins and how long it is, in bytes.
"""

import json
import subprocess
import sys
from pathlib import Path

from vocabulary import VOCABULARY, VOICES, file_of


def mp3(clip: Path) -> bytes:
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(clip), "-ac", "1", "-c:a", "libmp3lame", "-b:a", "40k",
         "-write_xing", "0", "-id3v2_version", "0", "-map_metadata", "-1", "-f", "mp3", "-"],
        check=True, capture_output=True,
    ).stdout


def main(clips: Path, target: Path, wanted: list[str]) -> None:
    target.mkdir(parents=True, exist_ok=True)
    for name in (f"{voice}-{lang}" for voice in VOICES for lang in VOCABULARY):
        if wanted and name not in wanted:
            continue
        files = {text: clips / name / f"{file_of(spoken)}.wav" for text, spoken in VOCABULARY[name[-2:]]().items()}
        if missing := [file.stem for file in files.values() if not file.exists()]:
            sys.exit(f"{name}: not recorded, or nobody has approved it: {', '.join(missing)}")
        index, data = {}, bytearray()
        for text, file in files.items():
            clip = mp3(file)
            index[text] = [len(data), len(clip)]
            data += clip
        (target / f"{name}.mp3").write_bytes(data)
        (target / f"{name}.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")) + "\n")
        print(f"{name}: {len(index)} clips, {len(data) / 1e6:.1f} MB")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:])
