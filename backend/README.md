# DartStats Backend

Laravel-API. Installation, Updates und Backups stehen in [`docs/`](../docs), die Schnittstelle in [`docs/API.md`](../docs/API.md).

`vendor/bin/phpunit` nutzt SQLite im Speicher. Für MariaDB oder MySQL die Variablen `DB_CONNECTION`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME` und `DB_PASSWORD` setzen. **Nur eine eigene Testdatenbank verwenden**, die Tests löschen Tabellen.
