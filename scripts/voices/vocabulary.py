"""Everything a recorded caller can say: what the app looks it up by, and how it is spoken.

The keys are the texts of `frontend/src/i18n` with the figures filled in. `recorded.test.ts` fails when
one of them is missing in a pack.
"""

from num2words import num2words

# Nobody can score these with three darts, and nobody can finish those.
IMPOSSIBLE = {163, 166, 169, 172, 173, 175, 176, 178, 179}
SCORES = [n for n in range(1, 181) if n not in IMPOSSIBLE]
DOUBLES = [*range(2, 41, 2), 50]


def words(n: int, lang: str) -> str:
    return num2words(n, lang=lang)


def german() -> dict[str, str]:
    say = lambda n: words(n, "de")
    place = ["Erster", "Zweiter", "Dritter", "Vierter", "Fünfter", "Sechster", "Siebter", "Achter"]
    return {
        "Game on": "Game on!",
        "Kein Treffer": "Kein Treffer.",
        "Bust": "Bust!",
        "Halbiert": "Halbiert!",
        "Match beendet": "Match beendet.",
        "Game Shot und das Match": "Game Shot, und das Match!",
        **{str(n): say(n).capitalize() + ("!" if n >= 100 else ".") for n in SCORES},
        **{f"Noch {n}": f"Noch {say(n)}." for n in SCORES},
        **{f"Minus {n}": f"Minus {say(n)}." for n in DOUBLES},
        **{f"{n} {'Mark' if n == 1 else 'Marks'}": f"{'Ein Mark' if n == 1 else say(n).capitalize() + ' Marks'}." for n in range(1, 10)},
        **{f"{n} Leben": f"{'Ein' if n == 1 else say(n).capitalize()} Leben." for n in range(1, 10)},
        **{f"Game Shot. Leg {n}": f"Game Shot! Leg {say(n)}." for n in range(1, 16)},
        **{f"{i + 1}. Platz": f"{name} Platz!" for i, name in enumerate(place)},
        # New ones go to the end: the clips are numbered.
        "Game Shot": "Game Shot!",
    }


def english() -> dict[str, str]:
    say = lambda n: words(n, "en_GB")
    ordinal = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth"]
    short = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th"]
    return {
        "Game on": "Game on!",
        "No score": "No score.",
        "Bust": "Bust!",
        "Halved": "Halved!",
        "Match finished": "Match finished.",
        "Game shot, and the match": "Game shot, and the match!",
        **{str(n): say(n).capitalize() + ("!" if n >= 100 else ".") for n in SCORES},
        **{f"You require {n}": f"You require {say(n)}." for n in SCORES},
        **{f"Minus {n}": f"Minus {say(n)}." for n in DOUBLES},
        **{f"{n} {'mark' if n == 1 else 'marks'}": f"{say(n).capitalize()} {'mark' if n == 1 else 'marks'}." for n in range(1, 10)},
        **{f"{n} {'life' if n == 1 else 'lives'}": f"{say(n).capitalize()} {'life' if n == 1 else 'lives'}." for n in range(1, 10)},
        **{f"Game shot, leg {n}": f"Game shot, leg {say(n)}!" for n in range(1, 16)},
        **{f"{short[i]} place": f"{name} place!" for i, name in enumerate(ordinal)},
        "Game shot": "Game shot!",
    }


VOICES = ["caller", "ruhig", "klar"]
VOCABULARY = {"de": german, "en": english}
