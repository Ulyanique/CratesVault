# CrateVault

**CrateVault** помогает подготовить зависимости Rust-проекта для сборки без доступа к crates.io. Можно импортировать `Cargo.lock`, скачать и проверить зафиксированные `.crate`-архивы, а затем создать vendor ZIP для полностью офлайн-сборки. Интерфейс по умолчанию на русском; язык переключается кнопкой **RU/EN**.

> **Статус:** ранний прототип. Это не полный Cargo-клиент и не Rust/SQLite-приложение. Сборка приложения и подготовка ZIP доступны в Electron desktop-версии. Для Arena.ai ниже описан отдельный путь: получить Rust toolchain через PyPI, взять crate-архивы из GitHub checkout и собрать локальный vendor-каталог без доступа к crates.io.

## Arena.ai: Rust и crates.io недоступны

Этот сценарий рассчитан на Linux `x86_64-unknown-linux-gnu` в Arena.ai, где нет предустановленного Rust/Cargo, но доступны GitHub-репозиторий и PyPI. Репозиторий содержит **ограниченный поднабор** crates.io: 814 архивов `crates/<name>/<version>.crate` (на момент обновления инструкции). Сначала проверьте, что все crates вашего `Cargo.lock` присутствуют; скрипт остановится с ошибкой, если отсутствует пакет или checksum не совпадает.

### 1. Клонируйте репозиторий

```sh
git clone https://github.com/Ulyanique/CratesVault.git
```

### 2. Установите Rust toolchain из PyPI

Для этого окружения используется `arena-rust-toolchain==1.97.0`: пакет и три data wheels загружаются с PyPI (в сумме около 297 МБ), а распаковка требует свободного места в `/tmp` и системного `tar`.

> **Предупреждение о пакете:** на PyPI опубликованы `data1`–`data3`, однако код установщика также пытается импортировать отсутствующий `data4`; установщик требует внешнюю команду `zstd`. Ниже workaround правит только установленный файл в отдельном временном virtualenv и создаёт временный `zstd` CLI shim на базе Python `zstandard`. Это не официальный исправленный релиз, не Windows-инструкция и не часть CrateVault runtime. На PyPI у релиза нет provenance; применяйте только если политика вашего Arena-окружения разрешает этот пакет.

```sh
python3 -m venv /tmp/arena-rust-venv
. /tmp/arena-rust-venv/bin/activate
python -m pip install --upgrade pip
python -m pip install \
  "arena-rust-toolchain==1.97.0" \
  "arena-rust-toolchain-data1==1.97.0" \
  "arena-rust-toolchain-data2==1.97.0" \
  "arena-rust-toolchain-data3==1.97.0" \
  zstandard

# Локально исправить только список пакетов в virtualenv: data4 на PyPI отсутствует.
python - <<'PY'
from pathlib import Path
import arena_rust_toolchain._install as installer
path = Path(installer.__file__)
source = path.read_text()
missing = '    "arena_rust_toolchain_data4",\n'
if missing not in source:
    raise SystemExit("Expected data4 entry was not found; inspect the package before proceeding")
path.write_text(source.replace(missing, ""))
PY

# Установщик вызывает внешнюю команду zstd; адаптируем её к модулю zstandard.
cat > "$VIRTUAL_ENV/bin/zstd" <<'PY'
#!/usr/bin/env python3
import shutil
import sys
import zstandard
with zstandard.ZstdDecompressor().stream_reader(sys.stdin.buffer) as source:
    shutil.copyfileobj(source, sys.stdout.buffer)
PY
chmod +x "$VIRTUAL_ENV/bin/zstd"
command -v tar >/dev/null || { echo "System tar is required" >&2; exit 1; }

RUST_ROOT="$(python - <<'PY'
import arena_rust_toolchain as toolchain
print(toolchain.install("/tmp/arena-rust-toolchain"))
PY
)"
export PATH="$RUST_ROOT/bin:$PATH"
rustc --version
cargo --version
```

Эта установка нужна только для Rust-проектов в Arena; запуск CrateVault UI не требует Rust. Если PyPI пакет изменился, patch не совпал или `rustc --version` не проходит — остановитесь, не отключайте проверки и не пытайтесь скачивать Rust с `static.rust-lang.org`.

### 3. Подготовьте проект без crates.io

В каталоге проекта, где уже лежит его `Cargo.lock`, вызовите скрипт из склонированного репозитория:

```sh
python3 /path/to/CrateVault/scripts/vendor_from_cratevault.py \
  --crates-dir /path/to/CrateVault/crates \
  --project-dir "$PWD"
cargo build --locked --offline
```

Скрипт использует только локальные `.crate` из клона CrateVault: проверяет SHA-256 каждого архива относительно Cargo.lock, безопасно распаковывает пакеты в `vendor/`, формирует `.cargo-checksum.json` и создаёт `.cargo/config.toml` с directory source и `offline = true`. Он не меняет Cargo.lock/Cargo.toml и не обращается к crates.io или GitHub во время сборки. Если `vendor/` или `.cargo/config.toml` уже существуют, скрипт не перезаписывает их; объедините конфигурацию вручную и повторите запуск. Если нужного crate нет в локальном наборе или checksum не совпадает, скрипт завершится до создания vendor-каталога.

Git-зависимости и сторонние registry скрипт явно отвергает; локальные path/workspace пакеты должны уже присутствовать в самом проекте. `Cargo.lock` должен быть актуальным и включать все зависимости. Сетевой доступ может понадобиться build scripts или native-зависимостям самого проекта; `--offline` запрещает Cargo обращаться к registry, но не является сетевой песочницей для произвольного build script.

**Не используйте sparse URL из следующего раздела как fallback в Arena без проверки доступности `raw.githubusercontent.com`.** Если egress к этому хосту закрыт, локальный vendor workflow выше — правильный вариант. Собранный `vendor/` можно архивировать и перенести в полностью изолированное окружение вместе с исходниками, Cargo.lock, установленным Rust toolchain и требуемыми системными библиотеками.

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
