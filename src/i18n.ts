import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';

export type Language = 'ru' | 'en';

const russian: Record<string, string> = {
  'WORKSPACE': 'РАБОЧАЯ ОБЛАСТЬ', 'Switch to English': 'Переключить на английский',
  'Projects': 'Проект', 'Browse': 'Каталог', 'Downloads': 'Загрузки', 'Storage': 'Хранилище', 'Collections': 'Подборки', 'Settings': 'Настройки',
  'Workspace': 'Рабочая область', 'Prepare offline': 'Офлайн-сборка', 'Simple mode': 'Простой режим', 'Advanced mode': 'Расширенный режим',
  'OFFLINE BUILDS': 'ОФЛАЙН-СБОРКА', 'Offline Cargo dependencies': 'Зависимости Cargo офлайн',
  'Load Cargo.lock to see its exact crates, then download them or get a vendor ZIP. Missing crates are fetched automatically.': 'Загрузите Cargo.lock, чтобы увидеть точный список crates, затем скачайте их или получите vendor ZIP. Недостающие архивы скачаются автоматически.',
  'Load Cargo.lock': 'Загрузите Cargo.lock', 'Select the lockfile for your project. CrateVault extracts exact crates.io versions and checksums.': 'Выберите Cargo.lock проекта. CrateVault извлечёт точные версии crates.io и их контрольные суммы.',
  'Choose Cargo.lock': 'Выбрать Cargo.lock', 'Choose a Cargo.lock file.': 'Выберите файл Cargo.lock.', 'Drop Cargo.lock here': 'Перетащите файл Cargo.lock сюда', 'Release to load Cargo.lock': 'Отпустите, чтобы загрузить Cargo.lock',
  'Drag the lockfile here to get the exact crate set for download or ZIP.': 'Перетащите сюда файл блокировки, чтобы получить точный набор crates для скачивания или ZIP-архива.',
  'Or choose a file manually': 'Или выберите файл вручную', 'Cargo.lock is ready': 'Cargo.lock загружен',
  'LOCKFILE': 'ФАЙЛ БЛОКИРОВКИ', 'Replace': 'Заменить', 'Cargo.lock exceeds 5 MB.': 'Файл Cargo.lock больше 5 МБ.', 'Cargo.lock has no [[package]] entries.': 'В Cargo.lock нет записей [[package]].',
  'A crates.io package entry is missing a valid name, exact version, or SHA-256 checksum.': 'В записи crates.io отсутствует корректное имя, точная версия или SHA-256 checksum.',
  'No crates.io registry packages found in this lockfile. Local, Git, and non-crates.io registry packages are not downloadable through this importer.': 'В Cargo.lock нет пакетов crates.io. Локальные, Git и другие registry-пакеты этим способом не скачиваются.', 'crates.io crates in Cargo.lock': 'crates.io crates в Cargo.lock',
  'archives downloaded and verified': 'архивов скачано и проверено', 'PACKAGE': 'ПАКЕТ', 'LOCKED VERSION': 'ЗАКРЕПЛЁННАЯ ВЕРСИЯ', 'STATUS': 'СТАТУС',
  'Verified': 'Проверен', 'Already stored': 'Уже сохранён', 'Failed': 'Ошибка', 'Not downloaded': 'Не скачан',
  'Download crates': 'Скачать crates', 'Get vendor ZIP': 'Получить vendor ZIP', 'Download requires desktop app': 'Скачивание — в приложении', 'ZIP requires desktop app': 'ZIP — в приложении',
  'Download canceled.': 'Загрузка отменена.', 'Download canceled. Verified archives are kept.': 'Загрузка отменена. Уже проверенные архивы сохранены.', 'Download already stopped.': 'Загрузка уже завершилась.', 'Could not cancel download.': 'Не удалось отменить загрузку.', 'ZIP not created; download canceled.': 'ZIP не создан: загрузка отменена.',
  'Browser mode can read Cargo.lock, but local downloads and ZIP creation require the Windows desktop app.': 'В браузере можно прочитать Cargo.lock, но скачивание и создание ZIP доступны в приложении для Windows.',
  'Import Cargo.lock in the desktop app first.': 'Сначала импортируйте Cargo.lock в приложении.', 'Offline archive downloads are available in the Windows desktop app.': 'Скачивание архивов доступно в приложении для Windows.',
  'Could not prepare the vendor ZIP.': 'Не удалось подготовить vendor ZIP.', 'Could not create vendor package.': 'Не удалось создать vendor-пакет.',
  'ZIP not created; some locked crates could not be verified.': 'ZIP не создан: не удалось скачать или проверить часть crates.',
  'Vendor ZIP created. Extract it into the matching project on the offline server.': 'Vendor ZIP создан. Распакуйте его в соответствующий проект на офлайн-сервере.',
  'PREFERENCES': 'НАСТРОЙКИ', 'Choose where CrateVault keeps downloaded crate archives.': 'Выберите папку для скачанных архивов crates.',
  'Storage folder': 'Папка хранения', 'Verified archives are saved beneath this directory.': 'Проверенные архивы сохраняются в этой папке.', 'Choose folder': 'Выбрать папку',
  'Storage root': 'Корневая папка', 'Crate archives': 'Архивы crates', 'Changing the folder affects future downloads. Existing archives are left in their current location and are not moved.': 'Новая папка будет использоваться для будущих загрузок. Существующие архивы останутся на прежнем месте.',
  'Public Cargo registry': 'Публичный Cargo registry', 'GitHub repo that serves the sparse index and crate archives.': 'GitHub-репозиторий с sparse-индексом и архивами crates.',
  'Save registry': 'Сохранить registry', 'Verify published': 'Проверить публикацию', 'Verify bytes': 'Проверить архивы', 'Working…': 'Выполняется…', 'Saving…': 'Сохранение…',
  'GitHub owner/repository': 'Владелец/репозиторий GitHub', 'Branch': 'Ветка', 'SPARSE INDEX URL': 'URL SPARSE-ИНДЕКСА',
  'After downloading crates, build the index in Storage and commit both': 'После скачивания crates соберите индекс в разделе «Хранилище» и опубликуйте папки',
  'to this public repository. Put this source replacement in each consumer project’s': 'в публичном репозитории. Добавьте замену источника в файл',
  'Checking published index records and crate URLs…': 'Проверка опубликованных записей индекса и URL архивов…',
  'Downloading published crate archives to verify their SHA-256 checksums…': 'Скачивание опубликованных архивов и проверка SHA-256…',
  'archives checked': 'архивов проверено', 'Checking published index and URLs': 'Проверка опубликованного индекса и URL',
  'Downloading published archive for checksum verification': 'Скачивание архива для проверки checksum', 'Cancel': 'Отменить', 'Stopping verification…': 'Остановка проверки…',
  'LOCAL ARCHIVES': 'ЛОКАЛЬНЫЕ АРХИВЫ', 'Crate archives currently stored in the selected folder.': 'Архивы crates в выбранной папке.',
  'Refresh': 'Обновить', 'Scanning…': 'Сканирование…', 'Build registry index': 'Собрать индекс registry', 'Indexing…': 'Индексация…',
  'ARCHIVES': 'АРХИВЫ', 'SPACE USED': 'ЗАНЯТО МЕСТА', 'CRATE': 'CRATE', 'VERSION': 'ВЕРСИЯ', 'SIZE': 'РАЗМЕР',
  'No crate archives in this folder yet': 'В этой папке пока нет архивов crates', 'Downloaded archives are retained here; CrateVault does not automatically remove them.': 'Скачанные архивы остаются здесь; CrateVault не удаляет их автоматически.',
  'Archives are kept until you remove them manually. Changing the storage folder does not move files from the previous location.': 'Архивы хранятся, пока вы не удалите их вручную. Смена папки не перемещает ранее скачанные файлы.',
  'CRATES.IO REGISTRY': 'РЕЕСТР CRATES.IO', 'Find your next dependency.': 'Найдите нужную зависимость.',
  'Search crates.io, choose versions, and build a portable dependency bundle.': 'Ищите crates.io, выбирайте версии и собирайте переносимый набор зависимостей.',
  'Import bundle': 'Импортировать набор', 'Search crates by name or description…': 'Поиск crates по имени или описанию…', 'Search': 'Найти', 'Searching…': 'Поиск…',
  'POPULAR CRATES': 'ПОПУЛЯРНЫЕ CRATES', 'Search to browse the registry': 'Введите запрос для поиска', 'Sorted by downloads': 'По числу загрузок',
  'Search the Rust crate registry': 'Поиск в реестре Rust crates', 'Find a crate by name or what it does. Results are fetched live from crates.io.': 'Найдите crate по имени или назначению. Результаты загружаются с crates.io.',
  'Select': 'Выбрать', 'Selected': 'Выбрано', 'Try again': 'Повторить', 'No description provided.': 'Описание отсутствует.', 'Repository': 'Репозиторий', 'downloads': 'загрузок',
  'TRANSFER QUEUE': 'ОЧЕРЕДЬ ЗАГРУЗКИ', 'Live progress and results for this app session.': 'Ход и результаты загрузок в этом сеансе.',
  'No download in this session': 'В этом сеансе загрузок нет', 'Import a Cargo.lock in Projects, then download its locked crates. Progress will appear here while the task runs.': 'Импортируйте Cargo.lock в разделе «Проект» и скачайте закреплённые crates. Здесь будет показан ход загрузки.',
  'Go to Projects': 'Перейти к проекту', 'ACTIVE DOWNLOAD': 'ИДЁТ ЗАГРУЗКА', 'LAST DOWNLOAD': 'ПОСЛЕДНЯЯ ЗАГРУЗКА', 'Downloading locked packages': 'Скачивание закреплённых пакетов',
  'Preparing queue': 'Подготовка очереди', 'Checking registry': 'Проверка registry', 'Connecting to crates.io': 'Подключение к crates.io', 'Downloading': 'Скачивание', 'Verifying SHA-256': 'Проверка SHA-256',
  'Saved dependency sets stay in this browser until you export them.': 'Сохранённые наборы остаются в этом браузере, пока вы их не экспортируете.',
  'No saved collections': 'Сохранённых подборок нет', 'Select crates in Browse and choose Save selection.': 'Выберите crates в каталоге и нажмите «Сохранить набор».',
  'Open': 'Открыть', 'Save selection': 'Сохранить набор', 'Export bundle': 'Экспортировать набор', 'Download offline packages': 'Скачать офлайн-пакеты',
  'Create server package (.zip)': 'Создать ZIP для сервера', 'BUNDLE NAME': 'ИМЯ НАБОРА', 'Export a portable': 'Экспорт переносимого',
  'Selection': 'Выбор', 'crate': 'crate', 'crates': 'crates', 'Your selection is empty.': 'Список пуст.', 'Add crates from Browse to get started.': 'Добавьте crates из каталога.',
  'Clear selection': 'Очистить выбор', 'Filter selected crates': 'Фильтр выбранных crates', 'No matching crates.': 'Совпадений нет.',
  'Choose a storage folder from the Windows desktop app.': 'Выберите папку в приложении для Windows.', 'Local workspace': 'Локальная рабочая область',
  'Desktop': 'Приложение', 'Browser': 'Браузер', 'Nothing is downloaded.': 'Ничего не скачано.',
  'Project analysis requires the CrateVault desktop backend.': 'Для анализа проекта требуется приложение CrateVault для Windows.',
  'No downloads have been started.': 'Загрузки ещё не запускались.',
  'Local storage inventory is available in desktop mode.': 'Список локальных архивов доступен в приложении.',
  'Browser mode cannot access local project folders or run Cargo.': 'Браузер не имеет доступа к папкам проекта и не может запускать Cargo.',
  'Crate acquisition is not available in this browser-only preview.': 'Скачивание crates недоступно в браузерном режиме.',
  'Archives and SQLite metadata are managed by the local Rust backend.': 'Архивами и метаданными управляет локальная Rust-служба.',
  'This preview stores selections in local browser storage. Nothing is downloaded.': 'В этой версии выбор хранится в браузере. Файлы не скачиваются.',
  'Could not parse Cargo.lock.': 'Не удалось прочитать Cargo.lock.', 'Add at least one crate to your selection.': 'Добавьте хотя бы один crate.',
  'Bundle exported.': 'Набор экспортирован.', 'Could not read bundle.': 'Не удалось прочитать набор.', 'Search failed': 'Ошибка поиска.',
  'Could not reach crates.io. Check your connection and try again.': 'Не удалось подключиться к crates.io. Проверьте соединение и повторите попытку.',
  'Choose version': 'Выбрать версию', 'Version': 'Версия', 'Download': 'Скачать', 'Downloading…': 'Скачивание…', 'Retry': 'Повторить', 'Stored': 'Сохранён', 'Downloaded': 'Скачан', 'Searching the crates.io registry…': 'Поиск в реестре crates.io…', 'results': 'результатов', 'Desktop app required: downloading crate archives and creating vendor ZIP files.': 'Для скачивания архивов crates и создания vendor ZIP откройте приложение CrateVault.',
  'Load Cargo.lock to inspect the exact dependency list. Downloading archives and creating a vendor ZIP require the CrateVault desktop app.': 'Загрузите Cargo.lock, чтобы посмотреть точный список зависимостей. Для скачивания архивов и создания vendor ZIP нужно приложение CrateVault.',
  'Drop a Cargo.lock file to inspect and filter its crates. Downloads are available in the desktop app.': 'Перетащите Cargo.lock, чтобы посмотреть и отфильтровать crates. Скачивание доступно в приложении.'
};

function translateText(text: string, language: Language): string {
  if (language === 'en') return text;
  const exact = russian[text];
  if (exact) return exact;
  let match = /^Imported (\d+) locked crates\.?(?:; skipped (\d+) Git, local\/path, or other-registry entries)?\.?$/.exec(text);
  if (match) return `Импортировано crates: ${match[1]}${match[2] ? `; пропущено неподдерживаемых источников: ${match[2]}` : ''}.`;
  match = /^Imported (\d+) locked crates\.io packages(?:; skipped (\d+) Git, local\/path, or other-registry entries)?\.$/.exec(text);
  if (match) return `Импортировано crates из Cargo.lock: ${match[1]}${match[2] ? `; исключено пакетов: ${match[2]}` : ''}.`;
  match = /^(\d+) results$/.exec(text);
  if (match) return `Результатов: ${match[1]}`;
  match = /^(\d+) crates$/.exec(text);
  if (match) return `Crates: ${match[1]}`;
  if (/^Preparing \d+ locked crates…$/.test(text)) return text.replace('Preparing', 'Подготовка').replace('locked crates', 'crates из Cargo.lock');
  if (/^\d+ locked archives verified and ready$/.test(text)) return text.replace('locked archives verified and ready', 'архивов проверено и готово');
  if (/^\d+ ready, \d+ failed$/.test(text)) return text.replace('ready', 'готово').replace('failed', 'ошибок');
  match = /^(\d+) Git, local\/path, or alternate-registry entries were not imported\. This vendor ZIP will not include them\.$/.exec(text);
  if (match) return `${match[1]} пакетов из Git, локальных путей или других registry пропущено; в vendor ZIP их не будет.`;
  match = /^Downloaded and checksum-verified (\d+) archives\.$/.exec(text);
  if (match) return `Скачано и проверено архивов: ${match[1]}.`;
  match = /^Indexed (\d+) crate archives\.$/.exec(text);
  if (match) return `Добавлено в индекс архивов: ${match[1]}.`;
  match = /^Saved (\d+) crates to (.+)$/.exec(text);
  if (match) return `Сохранено crates: ${match[1]}. Путь: ${match[2]}`;
  return text;
}

export function localizeNode(node: ReactNode, language: Language): ReactNode {
  if (language === 'en') return node;
  if (typeof node === 'string') return translateText(node, language);
  if (Array.isArray(node)) return node.map(child => localizeNode(child, language));
  if (!isValidElement(node)) return node;
  const element = node as ReactElement<Record<string, unknown>>;
  if (element.props.className === 'lock-table' || element.props.className === 'lock-table-row') return node;
  const props: Record<string, unknown> = {};
  for (const key of ['placeholder', 'title', 'aria-label', 'alt']) {
    if (typeof element.props[key] === 'string') props[key] = translateText(element.props[key] as string, language);
  }
  return cloneElement(element, props, localizeNode(element.props.children as ReactNode, language));
}
