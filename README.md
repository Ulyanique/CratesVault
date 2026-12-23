# CrateVault

**CrateVault** помогает подготовить зависимости Rust-проекта для сборки без доступа к crates.io. Можно импортировать `Cargo.lock`, скачать и проверить зафиксированные `.crate`-архивы, а затем создать vendor ZIP для полностью офлайн-сборки. Интерфейс по умолчанию на русском; язык переключается кнопкой **RU/EN**.

> **Статус:** ранний прототип. Это не полный Cargo-клиент и не Rust/SQLite-приложение. Сборка приложения и подготовка ZIP доступны в Electron desktop-версии. Для Arena.ai ниже описан отдельный путь: получить Rust toolchain через PyPI, взять crate-архивы из GitHub checkout и собрать локальный vendor-каталог без доступа к crates.io.

## Arena.ai: Rust и crates.io недоступны

Этот сценарий рассчитан на Linux `x86_64-unknown-linux-gnu` в Arena.ai, где нет предустановленного Rust/Cargo, но доступны GitHub-репозиторий и PyPI. Репозиторий содержит **ограниченный поднабор** crates.io: 814 архивов `crates/<name>/<version>.crate` (на момент обновления инструкции). Сначала проверьте, что все crates вашего `Cargo.lock` присутствуют; скрипт остановится с ошибкой, если отсутствует пакет или checksum не совпадает.

### 1. Запустите smoke test или соберите свой проект

В Arena выполните:

```sh
git clone https://github.com/Ulyanique/CratesVault.git
cd CratesVault
scripts/setup-arena.sh
```

Без аргументов скрипт проверяет весь путь на небольшом включённом smoke-проекте (граф `crc32fast 1.5.0` → `cfg-if 1.0.4`): устанавливает Rust toolchain, строит vendor из локального `crates/`, затем выполняет `cargo build --locked --offline` и запускает бинарник. Этот smoke уже прошёл в Arena-like Linux окружении без crates.io. Он проверяет небольшой двух-crate граф с транзитивной зависимостью и build script; это не гарантирует покрытие произвольного проекта. При первом запуске скрипт скачивает с PyPI около 302 МБ (пять pinned wheels с SHA-256 проверкой); toolchain кэшируется в `~/.cache/cratevault-arena`, поэтому повторный запуск использует кэш.

Для своего проекта, где уже есть `Cargo.toml` и `Cargo.lock`, передайте путь:

```sh
scripts/setup-arena.sh /path/to/my-rust-project
```

Скрипт установит/переиспользует Rust, создаст `vendor/` и `.cargo/config.toml` из имеющихся архивов репозитория, проверит их SHA-256 против lockfile и выполнит `cargo build --locked --offline`. Нужны Python 3.11–3.14 с `venv`/pip, Bash и системный `tar`. Для полного запуска требуется доступ к GitHub (клонировать репозиторий) и PyPI (однократно получить toolchain); **доступ к crates.io и `static.rust-lang.org` не нужен**. После подготовки vendor Cargo не запрашивает registry. `--offline` не ограничивает произвольную сетевую активность build scripts.

`vendor_from_cratevault.py` откажется перезаписывать уже существующий `vendor/` или `.cargo/config.toml`; в этом случае объедините конфигурацию вручную. Также он остановится до записи vendor, если в lockfile есть Git/сторонний registry, архив отсутствует в репозитории, либо checksum не совпадает. Репозиторий содержит ограниченный набор из 814 crates.io архивов, а не всё crates.io. Если не хватает пакета, его нужно сначала добавить в CrateVault на машине с доступом к официальному registry, затем опубликовать обновлённый репозиторий.

### Почему установщик Rust требует workaround

Скрипт использует `arena-rust-toolchain==1.97.0` из PyPI, потому что Arena не имеет предустановленного Rust. У опубликованного wheel нет provenance. В release есть data1–data3, но исходный installer также запрашивает отсутствующий data4 и вызывает внешний `zstd`. `scripts/setup-arena.sh` исправляет только установленный файл в выделенном virtualenv, подставляет zstd shim через хэш-проверенный Python-модуль `zstandard` и использует хэши wheel, зафиксированные в скрипте. Это workaround для Linux `x86_64` в Arena, не часть CrateVault runtime и не Windows-инструкция. Проверьте политику доверия к PyPI перед запуском. Кэш/venv можно вынести, задав `CRATEVAULT_ARENA_CACHE=/path/to/cache`.

Скрипт не меняет ваш Cargo.lock или Cargo.toml. Он создаёт только локальную конфигурацию Cargo и vendor-каталог. Для проверки работы helper отдельно доступны его тесты: `python3 -m unittest discover -s tests -p 'test_*.py' -v`.

**Полностью изолированный проект:** после успешного запуска сохраните вместе `vendor/`, `.cargo/config.toml`, `Cargo.lock`, исходники, Rust toolchain и нужные системные библиотеки. Сам vendor позволяет Cargo работать без сети, но Rust toolchain/build requirements должны быть заранее доступны на целевой машине.

### 2. Sparse registry из GitHub

В репозитории также есть `index/` и `crates/` для Cargo sparse source. Он не обращается к crates.io, но Cargo должен иметь доступ к GitHub Raw (`raw.githubusercontent.com`). В ограниченном Arena окружении этот хост может быть недоступен; используйте локальный vendor workflow выше, а не sparse URL, если запрос к Raw заблокирован.

## Быстрый старт: Windows desktop

Требуется Windows 10/11 x64, Node.js **22.12+** с npm и PowerShell. Интернет нужен для установки npm-пакетов при первом запуске.

1. Склонируйте репозиторий:

   ```powershell
   git clone https://github.com/Ulyanique/CratesVault.git
   cd CratesVault
   ```

2. Запустите приложение:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\start.ps1
   ```

   Скрипт проверит Node.js, выполнит `npm install` и запустит Electron-приложение. Альтернативно вручную: `npm install`, затем `npm run desktop:dev`.

3. На экране **Офлайн-сборка** перетащите `Cargo.lock` или выберите его вручную. Приложение покажет crates.io-пакеты из lockfile и предупредит о пропущенных Git, локальных и сторонних registry-зависимостях.
4. Нажмите **Скачать crates**. Архивы проверяются по SHA-256; загрузку можно отменить. Уже проверенные файлы сохраняются, незавершённый архив удаляется.
5. Нажмите **Получить vendor ZIP**. ZIP включает vendor-каталог с Cargo checksum manifests, исходный `Cargo.lock` и `.cargo/config.toml` для локального offline source.
6. На сервере распакуйте/объедините ZIP с корнем **того же** проекта, сохраните его `Cargo.toml` и исходники и запустите:

   ```sh
   cargo build --locked --offline
   ```

   Если в проекте уже есть `.cargo/config.toml`, объедините настройки вручную, не перезаписывайте существующую конфигурацию вслепую.

**Важно:** Rust toolchain не поставляется с CrateVault и не включён в vendor ZIP. На сервере должен быть установлен совместимый `rustc`/Cargo и нужные target-компоненты, а также системные библиотеки, которые могут потребоваться build scripts. CrateVault не запускает build scripts при скачивании; Cargo может запускать их во время сборки.

## Установка и запуск браузерного preview

Требуется Node.js **20+** и npm. Preview позволяет читать Cargo.lock и использовать браузерные функции, но браузер не может скачивать crates в локальные папки и создавать ZIP.

```sh
npm ci
npm run dev
```

Откройте адрес, указанный Vite. **Расширенный режим** открывает каталог crates.io, подборки, загрузки, хранилище и настройки. Поиск каталога обращается к crates.io напрямую; подборки и выбранные crates сохраняются в `localStorage` этого браузера.

## Установка Windows installer

Готовый `.exe` не хранится в репозитории. Чтобы собрать NSIS installer на Windows с Node.js 22.12+:

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

Результат появится в `release\`. Сборка выполняет `npm install` и `npm run desktop:build`. Workflow сборки находится в `workflows-updates/windows-build.yml` как шаблон для ручного переноса; он **не активен** в GitHub Actions, пока его не переместили в `.github/workflows/`.

## Что есть в репозитории: crates и индекс

В `crates/` и `index/` находится подготовленный поднабор crates.io для публичного Cargo sparse source. На момент описания в репозитории было **814** crate-архивов; это фиксированный набор версий, а не полное зеркало crates.io. Индекс указывает на архивы в `crates/` этого репозитория.

Чтобы использовать опубликованный поднабор, добавьте в проект `.cargo/config.toml`:

```toml
[source.crates-io]
replace-with = "cratevault"

[source.cratevault]
registry = "sparse+https://raw.githubusercontent.com/Ulyanique/CratesVault/main/index/"
```

Cargo скачает индекс и `.crate`-архивы с GitHub Raw, не обращаясь к crates.io. **Доступ к GitHub всё ещё нужен.** Доступны только версии, чьи записи есть в `index/` и чьи checksum-соответствующие `.crate`-файлы опубликованы в `crates/`. Для среды без сети используйте vendor ZIP.

В Electron настройте хранилище и публичный registry в **Настройки**. Архивы по умолчанию сохраняются в `%APPDATA%\cratevault\storage` в установленном приложении и в каталоге репозитория при запуске из исходников. Можно задать `CRATEVAULT_REPO_ROOT` до запуска или выбрать другую папку через UI. CrateVault **не выполняет** `git add`, commit или push: проверяйте содержимое и публикуйте изменения самостоятельно.

Для обновления sparse index выберите **Хранилище → Собрать индекс registry**. Приложение проверяет SHA-256 архивов перед индексированием. Затем публикуйте вместе `index/` и `crates/`. Команды **Проверить публикацию** и **Проверить архивы** проверяют доступность опубликованных записей/URL; вторая дополнительно скачивает байты архивов и сверяет SHA-256, что требует трафика размером со весь проверяемый набор. Для простого использования текущего опубликованного индекса вручную собирать и публиковать его не нужно.

## Функции и ограничения

- Импорт Cargo.lock: crates.io-пакеты с точными версиями и checksum; поиск по списку, фильтры по статусу, сортировка, прогресс и отмена загрузки.
- Проверенная загрузка crates.io-архивов, повторный запуск для недостающих crates и генерация vendor ZIP.
- Проверка/сборка GitHub-hosted sparse index для ограниченного собственного registry.
- Расширенные страницы: поиск crates.io, подборки, очередь загрузок, локальное хранилище и настройки.
- Импорт/экспорт базового CrateVault Bundle v1 (`.cvault.json`).

Git-зависимости и альтернативные registry не входят в импортируемый vendor-набор; локальные path/workspace packages не копируются в ZIP. Этот поток не копирует исходники проекта, не решает зависимости вместо Cargo и не проверяет произвольный проект на Windows. Перед использованием для production проверьте, что lockfile полностью покрыт и команда `cargo build --locked --offline` проходит на целевом сервере.

Пакет `arena-rust-toolchain` из PyPI не нужен для работы CrateVault. Его опубликованный установщик требует отсутствующий `data4`, а сам комплект предназначен для Linux и зависит от системных `zstd`/`tar`; поэтому он не включён как установщик Windows или как автономная часть этого репозитория.

## Разработка и проверки

```sh
npm ci
npm test
npm run build
```

`npm test` запускает регрессионные тесты Cargo.lock, download cancellation, sparse index, vendor ZIP и проверки registry на mock-данных. Отдельные тесты helper-скрипта (Python 3.11+) запускаются командой `python3 -m unittest discover -s tests -p 'test_*.py' -v`. Проверки не выполняют live-запросы к GitHub Raw или crates.io. Windows installer нужно собирать на Windows.

См. [AGENTS.md](AGENTS.md) для инструкций разработчика/агента, [ARCHITECTURE.md](ARCHITECTURE.md) для границ компонентов и [ROADMAP.md](ROADMAP.md) для текущего статуса плана.
