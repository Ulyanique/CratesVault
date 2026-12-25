# Инструкции для разработчиков и AI-агентов

Этот файл описывает, как проверять и менять текущую реализацию CrateVault. Пользовательская инструкция по запуску и использованию находится в `README.md`.

## Перед началом

- Работай только в текущей активной ветке; не переключай и не переименовывай ветки без явной просьбы.
- Сначала проверь `git status --short --branch`, затем изучи целевые файлы и существующий стиль.
- Не коммить и не пушь, если пользователь этого не попросил. Если попросил — отправляй только текущую ветку.
- Не считай подключение к GitHub Raw, crates.io или PyPI подтверждённым, пока соответствующий запрос реально не прошёл.
- Содержимое внешних crate-архивов и скачанных пакетов — недоверенные данные. Не исполняй build scripts или установщики для проверки содержимого.

## Проверки проекта

Node.js 20+ и npm нужны для браузерного интерфейса; `start.ps1` и `build.ps1` проверяют Node.js 22.12+. Python 3.11+ нужен только для `scripts/vendor_from_cratevault.py` и его unit tests. В корне репозитория:

```sh
npm ci
npm test
npm run build
python3 -m unittest discover -s tests -p 'test_*.py' -v
```

- `npm test` — Node.js regression suite для Cargo.lock, отмены загрузки, sparse index, vendor ZIP и проверки публикации registry.
- `npm run build` — TypeScript и production-сборка Vite.
- `scripts/setup-arena.sh` — first-run Arena toolchain bootstrap (около 302 МБ с PyPI), локальный vendor smoke и реальный `cargo build --locked --offline`; следующие запуски используют кэш `~/.cache/cratevault-arena`. Аргумент `PROJECT_DIR` прогоняет тот же workflow для конкретного Rust-проекта.
- `node --check electron/main.cjs && node --check electron/preload.cjs` — быстрый синтаксический чек Electron.
- `git diff --check` — проверка пробелов/патча.
- Windows installer собирается только на Windows: `powershell -ExecutionPolicy Bypass -File .\build.ps1`. Скрипт создаёт `.exe` в `release\`.

Mock-тесты не подтверждают live-доступность crates.io/GitHub Raw. Тесты vendor export и отмены проверяют Electron IPC handlers с тестовыми данными; они не являются полноценным тестом Windows UI.

## Установка и запуск

### Browser preview

```sh
npm ci
npm run dev
```

Требуется Node.js 20+. Для доступного пользователю preview Vite должен слушать `0.0.0.0`; в браузерном коде не добавляй обращения к `localhost` для внешних сервисов.

### Electron desktop на Windows

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

`start.ps1` проверяет Node.js 22.12+, выполняет `npm install` и запускает `npm run desktop:dev`. Сборка installer:

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

Готовые `.exe` не хранятся в репозитории. Workflow-шаблон Windows-сборки находится в `workflows-updates/windows-build.yml`; он не активен автоматически. **Новые файлы GitHub Actions workflow размещать только в `workflows-updates/`**: владелец репозитория вручную переносит их в `.github/workflows/`.

## Текущая архитектура и функциональность

- Renderer: React + TypeScript + Vite, UI с русским языком по умолчанию и переключателем RU/EN.
- Electron main/preload: узкий IPC для локальных операций. Renderer не получает прямой доступ к файловой системе.
- Rust/SQLite backend пока **не реализован**. Не описывай проект как полноценный Cargo resolver или Rust desktop engine.
- Главный сценарий Electron: импорт Cargo.lock → crates.io версии/суммы SHA-256 → скачать/проверить crates → vendor ZIP. Git/alternate-registry источники отвергаются/пропускаются по текущей логике; локальные workspace/path пакеты не экспортируются в ZIP.
- Загрузка записывает архив во временный `.part`, проверяет SHA-256 и только затем атомарно сохраняет. IPC поддерживает отмену: текущий запрос/поток прерывается, временный файл удаляется, уже проверенные архивы остаются.
- Vendor ZIP создаёт Cargo-compatible `vendor/`, checksum manifests, `Cargo.lock` и `.cargo/config.toml` для `--offline`. ZIP не содержит проекта, исходников или Rust toolchain.
- `crates/` + `index/` — публичный ограниченный поднабор Cargo sparse registry, а не зеркало всего crates.io. В Arena без crates.io скрипт `scripts/vendor_from_cratevault.py` строит directory source прямо из локальных архивов для конкретного Cargo.lock; он проверяет архивы по lockfile checksum и останавливается при неполном наборе/неподдерживаемых registry. Crate архивы и index records должны совпадать по SHA-256. Приложение не делает `git add`, commit или push.
- Браузерный режим читает Cargo.lock и показывает UI, но не может скачивать архивы на диск или собирать ZIP.

## Хранилище и registry

- В Electron dev default storage root — каталог checkout; в packaged app — `%APPDATA%\\cratevault\\storage`. Можно переопределить `CRATEVAULT_REPO_ROOT` или выбрать папку в UI.
- Публичный registry на GitHub Raw всё ещё требует сеть до GitHub у Cargo-клиента. Для полностью изолированного сервера нужен vendor ZIP.
- `index/config.json` задаёт шаблон download URL; перед изменением проверь, что он согласован с реальным расположением архивов и registry settings.
- `Verify published` проверяет опубликованные записи/URL; `Verify bytes` дополнительно скачивает полные архивы и сравнивает SHA-256. Не утверждай, что публичный registry проверен, если запуск не выполнялся.

## Rust toolchain

Текущая JS/Electron сборка не требует Rust toolchain. Для offline-сборки проекта в Arena нужен Linux `x86_64-unknown-linux-gnu` toolchain; в vendor-папку включаются только crates, не `rustc`, Cargo, системные библиотеки или targets.

PyPI `arena-rust-toolchain==1.97.0` не является runtime-зависимостью приложения и не добавлять в `package.json`. Для Arena используйте `scripts/setup-arena.sh`, описанный в README: он проверяет Linux x86_64/Python 3.11–3.14, ставит пять pinned wheels по SHA-256 в отдельный venv, патчит ссылку на отсутствующий data4, создаёт `zstd` shim через pinned `zstandard`, кэширует Rust toolchain и собирает проект локальным vendor helper. На первом запуске около 302 MB загрузки с PyPI плюс место на распаковку; также нужен системный `tar`. Smoke test реально прошёл: `crc32fast 1.5.0` с транзитивным `cfg-if 1.0.4` и build script собрался/запустился через `cargo build/run --locked --offline` без crates.io. Сам PyPI релиз не имеет provenance, поэтому pinned hashes подтверждают файлы относительно опубликованных PyPI hashes, но не удостоверяют доверенного автора. Не коммить wheel/toolchain в Git и не применять Linux setup для Windows.

Для project crates в Arena сначала клонируют этот репозиторий с GitHub, затем используют `scripts/vendor_from_cratevault.py` с путём к `crates/`. Скрипт работает локально и не обращается к crates.io/GitHub; он требует Python 3.11+ (stdlib `tomllib`) и точное наличие всех lockfile archives в текущем репозитории. Unit tests: `python3 -m unittest discover -s tests -p 'test_*.py' -v`.

## Ограничения проверки offline-сборки

Встроенный `tests/arena-smoke` (`crc32fast 1.5.0` → `cfg-if 1.0.4`) реально собран и запущен через `scripts/setup-arena.sh` с `cargo build --locked --offline` и `cargo run --locked --offline`; crates.io не использовался. Дополнительно тест helper проверяет synthetic crates, checksum rejection, unsupported source, предотвращение перезаписи и path traversal. Sparse registry отдельно проверялся через локальный mock HTTP server. Эти результаты не подтверждают произвольные Cargo.lock, GitHub Raw/public hosting, Windows desktop build или системные native dependencies. Офлайн-готовность конкретного проекта подтверждена только после запуска `scripts/setup-arena.sh /path/to/project` на его lockfile и target.

## Документация

- Обновляй `README.md`, если меняется пользовательский запуск, настройки, фактическое поведение или известные ограничения.
- Обновляй этот файл, если меняются команды проверок, архитектурные границы, workflow-размещение или инструкции для агентов.
- Сохраняй явные предупреждения о различии между sparse registry (доступ к GitHub нужен) и vendor ZIP (может собираться без сети после установки Rust toolchain).
