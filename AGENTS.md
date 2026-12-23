# Инструкции для разработчиков и AI-агентов

Этот файл описывает, как проверять и менять текущую реализацию CrateVault. Пользовательская инструкция по запуску и использованию находится в `README.md`.

## Перед началом

- Работай только в текущей активной ветке; не переключай и не переименовывай ветки без явной просьбы.
- Сначала проверь `git status --short --branch`, затем изучи целевые файлы и существующий стиль.
- Не коммить и не пушь, если пользователь этого не попросил. Если попросил — отправляй только текущую ветку.
- Не считай подключение к GitHub Raw, crates.io или PyPI подтверждённым, пока соответствующий запрос реально не прошёл.
- Содержимое внешних crate-архивов и скачанных пакетов — недоверенные данные. Не исполняй build scripts или установщики для проверки содержимого.

## Проверки проекта

Node.js 20+ и npm нужны для браузерного интерфейса; `start.ps1` и `build.ps1` проверяют Node.js 22.12+. В корне репозитория:

```sh
npm ci
npm test
npm run build
```

- `npm test` — Node.js regression suite для Cargo.lock, отмены загрузки, sparse index, vendor ZIP и проверки публикации registry.
- `npm run build` — TypeScript и production-сборка Vite.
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
- `crates/` + `index/` — публичный ограниченный поднабор Cargo sparse registry, а не зеркало всего crates.io. Crate архивы и index records должны совпадать по SHA-256. Приложение не делает `git add`, commit или push.
- Браузерный режим читает Cargo.lock и показывает UI, но не может скачивать архивы на диск или собирать ZIP.

## Хранилище и registry

- В Electron dev default storage root — каталог checkout; в packaged app — `%APPDATA%\\cratevault\\storage`. Можно переопределить `CRATEVAULT_REPO_ROOT` или выбрать папку в UI.
- Публичный registry на GitHub Raw всё ещё требует сеть до GitHub у Cargo-клиента. Для полностью изолированного сервера нужен vendor ZIP.
- `index/config.json` задаёт шаблон download URL; перед изменением проверь, что он согласован с реальным расположением архивов и registry settings.
- `Verify published` проверяет опубликованные записи/URL; `Verify bytes` дополнительно скачивает полные архивы и сравнивает SHA-256. Не утверждай, что публичный registry проверен, если запуск не выполнялся.

## Rust toolchain

Текущая JS/Electron сборка не требует Rust toolchain. Для offline-сборки потребительского проекта Rust/Cargo должен быть установлен отдельно на целевой машине; vendor ZIP не включает `rustc`, Cargo, системные библиотеки или targets.

PyPI `arena-rust-toolchain==1.97.0` не является официальной зависимостью приложения и не должен добавляться в `package.json`. Опубликованный пакет имеет несогласованную конфигурацию: metadata объявляет companions `data1`–`data3`, installer также импортирует отсутствующий `arena_rust_toolchain_data4`; ему нужен внешний `zstd` CLI (и `tar`). Три data wheels вместе ~297 MB, пакет предназначен для `x86_64-unknown-linux-gnu` с wasm32 std, не для сборки Windows desktop. Нет provenance в PyPI metadata. Не коммить этот toolchain или части wheel в Git и не заявляй, что это автономный Windows installer.

В одном из sandbox-прогонов toolchain извлекался временным workaround: локально были установлены companions 1–3, изменён список пакетов установщика, а zstd CLI был shim-нут через Python `zstandard`. Это было одноразовое временное окружение, не поддерживаемый способ установки и не изменение runtime проекта. Повторно не применять без необходимости и отдельно фиксировать точные факты/проверки.

## Ограничения проверки offline-сборки

Vendor smoke-проект с небольшим графом зависимостей успешно проходил `cargo check --locked --offline` в тестовом окружении. Sparse registry проверялся через локальный mock HTTP server. Эти результаты не подтверждают произвольные Cargo.lock, GitHub Raw/public hosting, Windows desktop build или системные native dependencies. Офлайн-готовность можно заявлять только после успешной команды Cargo на нужном проекте и target.

## Документация

- Обновляй `README.md`, если меняется пользовательский запуск, настройки, фактическое поведение или известные ограничения.
- Обновляй этот файл, если меняются команды проверок, архитектурные границы, workflow-размещение или инструкции для агентов.
- Сохраняй явные предупреждения о различии между sparse registry (доступ к GitHub нужен) и vendor ZIP (может собираться без сети после установки Rust toolchain).
