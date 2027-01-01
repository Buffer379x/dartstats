"""Everything a recorded caller can say: what the app looks it up by, and how it is spoken.

The keys are the texts of `frontend/src/i18n` with the figures filled in. `recorded.test.ts` fails when
one of them is missing in a pack.
"""

import re

from num2words import num2words

# Nobody can score these with three darts.
IMPOSSIBLE = {163, 166, 169, 172, 173, 175, 176, 178, 179}
SCORES = [n for n in range(1, 181) if n not in IMPOSSIBLE]
# The JDC Challenge gives 100 more for a Shanghai, on 10 to 20.
WITH_BONUS = [n for n in range(160, 221, 6) if n not in SCORES]
# Bob's 27 takes the double that was missed, and at the end whatever is left: always an odd number.
MINUS = [*range(2, 41, 2), 50, *range(1, 50, 2)]
SIDES = 16


def words(n: int, lang: str) -> str:
    return num2words(n, lang=lang)


def ordinal(n: int, lang: str) -> str:
    return num2words(n, lang=lang, to="ordinal")


def german() -> dict[str, str]:
    say = lambda n: words(n, "de")
    return {
        "Game on": "Game on!",
        "Kein Treffer": "Kein Treffer.",
        "Bust": "Bust!",
        "Halbiert": "Halbiert!",
        "Killer": "Killer!",
        "Match beendet": "Match beendet.",
        "Game Shot und das Match": "Game Shot, und das Match!",
        **{str(n): say(n).capitalize() + ("!" if n >= 100 else ".") for n in SCORES + WITH_BONUS},
        **{f"Noch {n}": f"Noch {say(n)}." for n in SCORES},
        **{f"Minus {n}": f"Minus {say(n)}." for n in MINUS},
        **{f"{n} {'Mark' if n == 1 else 'Marks'}": f"{'Ein Mark' if n == 1 else say(n).capitalize() + ' Marks'}." for n in range(1, 10)},
        **{f"{n} Leben": f"{'Ein' if n == 1 else say(n).capitalize()} Leben." for n in range(1, 10)},
        **{f"Game Shot. Leg {n}": f"Game Shot! Leg {say(n)}." for n in range(1, 16)},
        **{f"{n}. Platz": f"{ordinal(n, 'de').capitalize()}r Platz!" for n in range(1, SIDES + 1)},
        "Game Shot": "Game Shot!",
    }


def english() -> dict[str, str]:
    say = lambda n: words(n, "en_GB")
    short = lambda n: f"{n}{ {1: 'st', 2: 'nd', 3: 'rd'}.get(n, 'th') }"
    return {
        "Game on": "Game on!",
        "No score": "No score.",
        "Bust": "Bust!",
        "Halved": "Halved!",
        "Killer": "Killer!",
        "Match finished": "Match finished.",
        "Game shot, and the match": "Game shot, and the match!",
        **{str(n): say(n).capitalize() + ("!" if n >= 100 else ".") for n in SCORES + WITH_BONUS},
        **{f"You require {n}": f"You require {say(n)}." for n in SCORES},
        **{f"Minus {n}": f"Minus {say(n)}." for n in MINUS},
        **{f"{n} {'mark' if n == 1 else 'marks'}": f"{say(n).capitalize()} {'mark' if n == 1 else 'marks'}." for n in range(1, 10)},
        **{f"{n} {'life' if n == 1 else 'lives'}": f"{say(n).capitalize()} {'life' if n == 1 else 'lives'}." for n in range(1, 10)},
        **{f"Game shot, leg {n}": f"Game shot, leg {say(n)}!" for n in range(1, 16)},
        **{f"{short(n)} place": f"{ordinal(n, 'en_GB').capitalize()} place!" for n in range(1, SIDES + 1)},
        "Game shot": "Game shot!",
    }


def file_of(spoken: str) -> str:
    """The name of a clip follows from its words, so that other words are never taken from an old recording."""
    plain = spoken.lower().translate(str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"}))
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-")


VOICES = ["caller", "ruhig", "klar"]
VOCABULARY = {"de": german, "en": english}
