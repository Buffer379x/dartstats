# Aufgezeichnete Stimmen

Die Stimmen „Caller“, „Ruhig“ und „Klar“ sind künstlich erzeugt und ahmen keine echte Person nach. Sie entstehen einmal während der Entwicklung. In der App und auf dem Webspace läuft kein Sprachmodell, dort liegen nur fertige Dateien unter `frontend/src/caller/packs`.

Werkzeug: [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) (Apache-2.0), erst `VoiceDesign` für die drei Grundaufnahmen nach einer Beschreibung in Worten, dann `Base` für alle Ansagen mit der Grundaufnahme als Vorlage. Jede Ansage hört danach [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (MIT) ab. Stimmt das Gehörte nicht, wird sie bis zu fünfmal neu gesprochen, ein einzelnes kurzes Wort bis zu fünfzehnmal.

| Datei | Aufgabe |
|---|---|
| `vocabulary.py` | alles, was zu sagen ist: der Text der App und wie er gesprochen wird |
| `generate.py` | spricht, prüft und speichert jede Ansage als WAV |
| `pack.py` | fasst sie je Stimme und Sprache zu einer Datei mit Verzeichnis zusammen |
| `references` | die Grundaufnahmen und ihr Wortlaut |

## Neue Ansage oder geänderter Text

Der Schlüssel im Verzeichnis ist genau der Text aus `frontend/src/i18n`. `recorded.test.ts` schlägt an, sobald einer fehlt. Dann `vocabulary.py` ergänzen und die Dateien neu erzeugen:

```bash
docker build -t dartstats-voices scripts/voices
run() { docker run --rm -v "$PWD/scripts/voices:/gen:ro" -v "$HOME/dartstats-voices:/clips" -v "$PWD/frontend/src/caller/packs:/packs" -v dartstats-voices-models:/root/.cache/huggingface dartstats-voices "$@"; }
run python /gen/generate.py /gen/references /clips
run python /gen/pack.py /clips /packs
```

Ohne Grafikkarte dauert ein voller Durchlauf mit acht Kernen viele Stunden. Vorhandene Aufnahmen bleiben, der Lauf lässt sich also unterbrechen. Eine Datei heißt wie ihr Wortlaut, geänderter Text wird also neu gesprochen. Was auch der letzte Versuch nicht sicher getroffen hat, meldet `CHECK` und liegt als `*.unsure.wav` da. `pack.py` nimmt solche Aufnahmen nicht. Der nächste Lauf versucht sie neu, oder jemand hört sie an und benennt sie in `*.wav` um.
