# Synora Graph Viewer

Інтерактивний переглядач графа, який будує `SynoraEngine`. Працює як десктопний застосунок Electron (`synora visualize`) або як сторінка в браузері для розробки. Це допоміжний інструмент, а не частина бібліотеки чи вимог MVP.

Стек: React 19, TypeScript, Vite, Cytoscape.js, звичайний CSS, Electron.

## Десктопний режим: `synora visualize`

Потрібен Node.js 22.12 або новіший (Electron 45; див. `devEngines` у `package.json`).

```bash
npm ci               # встановлює npm-пакет electron, без бінарника
npm run build        # бібліотека в dist/ і переглядач у dist/viewer/
npm link             # команда synora у терміналі
synora visualize ./examples/notes
synora visualize .
synora visualize "/path/to/my notes"
```

Без `npm link`: `node dist/cli.js visualize ./examples/notes`.

Electron 45 завантажує свій бінарник не під час `npm ci`, а під час першого звернення до пакета, тобто першого запуску `synora visualize` після перевірки директорії (`Downloading Electron binary...`). Для цього потрібен доступ до мережі; завантажений архів кешується, тож наступні запуски працюють офлайн.

CLI перевіряє директорію, запускає Electron як дочірній процес і чекає на нього. Закриття вікна завершує застосунок і повертає керування терміналу з кодом `0`; `Ctrl+C` закриває застосунок з кодом `130`, `SIGTERM` для CLI передається Electron. Помилки:

- директорії немає або це файл — `Error: cannot read directory … (not-found | not-a-directory)`, код `1`, вікно не відкривається;
- немає пакета `electron` — порада виконати `npm ci` (Node.js 22.12+), код `1`;
- бінарник Electron не вдалося завантажити — порада перевірити мережу й виконати `npx install-electron`, код `1`;
- `dist/viewer/` не зібрано — порада виконати `npm run build`, код `1`.

Лише переглядач, без бібліотеки: `npm run build:desktop`. Запуск Electron напряму (збирає переглядач перед стартом):

```bash
npm run graph:desktop -- --dir examples/notes
```

## Браузерний режим (розробка)

```bash
npm run graph:visualize -- --dir examples/notes   # сервер Vite, зазвичай http://localhost:5173/
npm run graph:build -- --dir examples/notes       # статична збірка з даними в tools/graph-viewer/dist/
```

Тут знімок графа вбудовується в сторінку через модуль `virtual:synora-graph`. Аргументи після `--` читає конфігурація Vite, тому параметри самого Vite (наприклад, порт) там не працюють.

Десктопну сторінку можна відкрити з сервера Vite (з гарячим перезавантаженням): у першому терміналі `npm run graph:visualize -- --dir examples/notes`, у другому —

```bash
npm run build:desktop
SYNORA_VIEWER_URL=http://localhost:5173/desktop.html npx electron dist/viewer/electron/main.cjs --dir examples/notes
```

## Що показує

- усі нотатки як вершини, підписані значенням `title`, зокрема ізольовані;
- ребра з `getEdges()` зі стрілками напрямку, включно з петлями; невизначені та неоднозначні посилання ребер не створюють;
- назву директорії, кількість нотаток і ребер, кнопку «Fit to screen»;
- для вибраної нотатки: `title`, шлях (`NoteId`), aliases, tags, in-degree, out-degree, вхідні та вихідні нотатки; вибрана вершина та її сусіди підсвічуються, решта графа приглушується;
- масштабування, переміщення й перетягування вершин.

## Як влаштовано

```text
src/cli/visualize.ts         CLI: перевірка директорії, запуск Electron, коди виходу, сигнали
tools/graph-viewer/
  synora-graph.ts            loadSnapshot(dir): SynoraEngine.build() → GraphSnapshot; плагін Vite для браузера
  src/snapshot.ts            типи знімка й createSnapshot(engine) через публічний API
  src/App.tsx, components/   спільний React-інтерфейс: GraphCanvas (Cytoscape.js), NoteDetails, Toolbar
  src/main.tsx, index.html   вхід браузерного режиму (дані з virtual:synora-graph)
  src/desktop.tsx, desktop.html  вхід десктопного режиму (дані з window.synora.getGraph())
  electron/main.ts           головний процес: будує знімок, віддає сторінку з synora://app, IPC
  electron/preload.ts        contextBridge: лише getGraph()
  electron/protocol.ts       CSP, перевірка шляхів і відправника IPC
  electron/vite.config.ts    збірка main.cjs і preload.cjs (рушій вбудовано)
  vite.desktop.config.ts     збірка десктопної сторінки в dist/viewer/desktop/
  tests/                     тести Vitest
```

Потік даних у десктопному режимі: головний процес викликає `SynoraEngine.build()` для директорії, створює знімок і відповідає ним на IPC-запит `synora:get-graph`. Сторінка отримує готові дані й не розбирає Markdown, не визначає посилань і не має доступу до файлової системи.

Безпека:

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`;
- preload відкриває сторінці лише `window.synora.getGraph()`, без `ipcRenderer`;
- IPC-обробник приймає запити лише від `synora://app` (або від `SYNORA_VIEWER_URL`, якщо його задано) і без аргументів;
- сторінка й ресурси віддаються з `dist/viewer/desktop/` через власну схему `synora://app` з заголовком Content-Security-Policy: скрипти лише власні, без мережі;
- запити поза директорією переглядача відхиляються;
- нові вікна й переходи на інші сторінки заборонено;
- React виводить дані нотаток як текст, а Cytoscape.js малює підписи на canvas, тож вміст нотаток не може вставити HTML чи скрипт.

## Обмеження

- Знімок будується під час запуску; після зміни нотаток застосунок потрібно перезапустити.
- Інсталяторів (`.dmg`, `.exe`) і автооновлень немає; переглядач запускається з клону репозиторію, де Electron встановлено як devDependency.
- Перший запуск потребує мережі для завантаження бінарника Electron; якщо воно не вдалося, у терміналі спершу буде стек помилки від інсталятора Electron, а потім пояснення Synora.
- CSP дозволяє inline-стилі (`style-src 'unsafe-inline'`), бо Cytoscape.js задає атрибути `style` своєму контейнеру; inline-скрипти заборонено.
- Розміщення вершин — вбудований layout `cose` з Cytoscape.js; на дуже великих графах він може працювати повільно.
- Проблемні посилання й діагностики YAML не показуються; для них є CLI (`synora problems`).
- Вікно Electron і `GraphCanvas` не покрито автоматичними тестами; тести перевіряють дані, IPC, протокол, збірку, CLI та текстові компоненти.
