"""Speaks the vocabulary with the voices of the app, listens to every clip again and keeps the best.

    generate.py <references> <clips> [voice-language ...]

<references> holds `<voice>-<language>.wav` and the words spoken in it as `<language>.txt`. Clips
that are there already are kept, so a run can be stopped and continued. What no try got right is kept
as `*.unsure.wav`: the next run tries it again, and pack.py does not take it. See README.md.
"""

import difflib
import re
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from faster_whisper import WhisperModel
from num2words import num2words
from qwen_tts import Qwen3TTSModel
from torchaudio.functional import resample

from vocabulary import SIDES, VOCABULARY, VOICES, file_of, ordinal

MODEL = "Qwen/Qwen3-TTS-12Hz-1.7B-Base"
LANGUAGES = {"de": "German", "en": "English"}
# More at once is hardly faster, and 24 took more than 20 GB of memory.
BATCH = 8
TRIES = 5
# A word on its own is over before the small listener has understood it, and comes out slurred more often.
SHORT_TRIES = 15
RATE = 24000
# Right numbers and nearly the right letters: the listener spells "Marks" and "Bust" in its own way.
GOOD = 0.8

NUMBERS = {
    lang: {re.sub(r"[^a-zäöüß]", "", num2words(n, lang=code).lower()): str(n) for n in range(221)}
    for lang, code in (("de", "de"), ("en", "en_GB"))
}
NUMBERS["de"] |= {word.removeprefix("ein"): n for word, n in NUMBERS["de"].items() if word.startswith("einhundert")}
NUMBERS["de"] |= {ordinal(n, "de") + "r": str(n) for n in range(1, SIDES + 1)}
# What the listener writes now and then for "sechs", which sounds the same.
NUMBERS["de"]["sex"] = "6"
NUMBERS["en"] |= {ordinal(n, "en_GB"): str(n) for n in range(1, SIDES + 1)}
# Turn the meaning around, however few letters they are.
DECISIVE = {"kein", "no", "minus"}
# Sound the same.
SPELLED = {"max": "marks"}


def heard_as(text: str, lang: str) -> str:
    """Digits and words for the same number are the same here, and so are upper and lower case."""
    text = re.sub(r"(\d)(st|nd|rd|th)\b", r"\1", text.lower())
    text = re.sub(r"(?<!\S)-(?=\d)", "minus ", text)
    text = re.sub(r"[^0-9a-zäöüß ]", " ", text.replace("-", " "))
    numbers = NUMBERS[lang]
    parts, out, i = text.split(), [], 0
    while i < len(parts):
        for j in range(min(len(parts), i + 7), i, -1):
            if (joined := "".join(parts[i:j])) in numbers:
                out.append(numbers[joined])
                i = j
                break
        else:
            out.append(SPELLED.get(parts[i], parts[i]))
            i += 1
    return " ".join(out)


def score(spoken: str, transcript: str, lang: str) -> float:
    """1 is exactly what was asked for. A wrong number or the opposite is worth nothing, however close it sounds."""
    want, got = heard_as(spoken, lang), heard_as(transcript, lang)
    if re.findall(r"\d+", want) != re.findall(r"\d+", got):
        return 0.0
    if DECISIVE & set(want.split()) != DECISIVE & set(got.split()):
        return 0.0
    return difflib.SequenceMatcher(None, want, got).ratio()


def is_short(text: str) -> bool:
    return len(text) <= 10 and " " not in text


def trimmed(wave: np.ndarray, rate: int) -> np.ndarray:
    """Without the silence around it, all equally loud, with soft edges."""
    step = rate // 100
    frames = wave[: len(wave) // step * step].reshape(-1, step)
    level = np.sqrt((frames**2).mean(axis=1))
    loud = np.flatnonzero(level > max(level.max() * 0.02, 1e-4))
    if len(loud) == 0:
        return wave[:0]
    wave = wave[max(0, loud[0] - 3) * step : (loud[-1] + 9) * step].copy()
    speech = level[loud[0] : loud[-1] + 1]
    wave *= 0.11 / np.sqrt((speech[speech > level.max() * 0.1] ** 2).mean())
    peak = np.abs(wave).max()
    if peak > 0.95:
        wave = np.tanh(wave / 0.95 * 1.1) * 0.95 / np.tanh(max(peak / 0.95 * 1.1, 1.1))
    fade = np.linspace(0, 1, step)
    wave[:step] *= fade
    wave[-3 * step :] *= np.linspace(1, 0, 3 * step)
    return wave


def without_end(wave: np.ndarray, rate: int) -> tuple[np.ndarray, int]:
    """Without the silence at its end: after that the model often takes the next text for finished as well and says nothing."""
    step = rate // 50
    level = np.sqrt((wave[: len(wave) // step * step].reshape(-1, step) ** 2).mean(axis=1))
    return wave[: (np.flatnonzero(level > level.max() * 0.03)[-1] + 4) * step], rate


def main(references: Path, clips: Path, wanted: list[str]) -> None:
    torch.set_num_threads(7)
    torch.manual_seed(180)
    ears = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=4)
    sharp_ears = WhisperModel("large-v3-turbo", device="cpu", compute_type="int8", cpu_threads=4)
    model = Qwen3TTSModel.from_pretrained(MODEL, device_map="cpu", dtype=torch.float32)

    for voice in VOICES:
        for lang, language in LANGUAGES.items():
            if wanted and f"{voice}-{lang}" not in wanted:
                continue
            folder = clips / f"{voice}-{lang}"
            folder.mkdir(parents=True, exist_ok=True)
            prompt = model.create_voice_clone_prompt(
                ref_audio=without_end(*sf.read(references / f"{voice}-{lang}.wav", dtype="float32")),
                ref_text=(references / f"{lang}.txt").read_text().strip(),
            )
            entries = list(VOCABULARY[lang]().values())
            files = [folder / f"{file_of(text)}.wav" for text in entries]
            assert len(set(files)) == len(files)
            best: dict[int, tuple[float, np.ndarray, str]] = {}
            for attempt in range(SHORT_TRIES):
                open_ = [
                    i for i, text in enumerate(entries)
                    if not files[i].exists() and best.get(i, (0,))[0] < GOOD and (attempt < TRIES or is_short(text))
                ]
                # Equally long texts together: a batch takes as long as its longest one.
                open_.sort(key=lambda i: len(entries[i]))
                for start in range(0, len(open_), BATCH):
                    batch = open_[start : start + BATCH]
                    texts = [entries[i] for i in batch]
                    # Another ending changes how a short word is pronounced.
                    spoken = [t[:-1] + ".!,"[attempt % 3] if attempt and is_short(t) else t for t in texts]
                    began = time.time()
                    waves, rate = model.generate_voice_clone(
                        text=spoken, language=[language] * len(batch), voice_clone_prompt=prompt,
                        max_new_tokens=24 + 2 * max(map(len, texts)),
                    )
                    assert rate == RATE
                    for i, text, wave in zip(batch, texts, waves):
                        wave = trimmed(np.asarray(wave, dtype=np.float32), rate)
                        if len(wave) < rate // 5:
                            continue
                        heard = np.pad(resample(torch.from_numpy(wave), rate, 16000).numpy(), 8000)
                        points, said = -1.0, ""
                        for listener in [sharp_ears] if is_short(text) else [ears, sharp_ears]:
                            if points < GOOD:
                                words = " ".join(s.text for s in listener.transcribe(heard, language=lang, beam_size=3)[0]).strip()
                                points, said = max((points, said), (score(text, words, lang), words))
                        # Far too long for its words: something was said twice or dragged out.
                        if len(wave) / rate > 0.9 + 0.095 * len(text):
                            points *= 0.5
                        if points > best.get(i, (-1,))[0]:
                            best[i] = (points, wave, said)
                            if points >= GOOD:
                                sf.write(files[i], wave, rate)
                                files[i].with_suffix(".unsure.wav").unlink(missing_ok=True)
                    print(f"{voice}-{lang} try {attempt + 1}: {start + len(batch)}/{len(open_)}, {time.time() - began:.0f} s", flush=True)
            for i, (points, wave, said) in sorted(best.items()):
                if points < GOOD:
                    sf.write(files[i].with_suffix(".unsure.wav"), wave, RATE)
                    print(f"CHECK {voice}-{lang} {files[i].stem} wanted {entries[i]!r}, heard {said!r}, {points:.2f}", flush=True)
            print(f"DONE {voice}-{lang}", flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:])
