# Synora

Synora — бібліотека на TypeScript для побудови орієнтованого графа знань із директорії Markdown-нотаток. До бібліотеки додано інтерфейс командного рядка `synora`.

Нотатки часто посилаються одна на одну через wiki-посилання `[[...]]`, але зв'язки між ними видно лише при ручному перегляді. Synora сканує директорію, розбирає кожну нотатку, визначає, на яку нотатку вказує кожне посилання, і будує граф, у якому вершини — нотатки, а ребра — однозначно визначені посилання. Отриманий граф можна аналізувати: знаходити найкоротші шляхи, ізольовані нотатки, групи пов'язаних нотаток і цикли, а також переглядати невизначені та неоднозначні посилання.

Проєкт виконується як курсова робота з дисципліни «Компоненти програмної інженерії. Частина 4. Якість та тестування програмного забезпечення». Вимоги та архітектуру описано в [дизайн-документації](docs/design/README.md).

## Зміст

- [Як це працює](#як-це-працює)
- [Можливості](#можливості)
- [Вимоги та встановлення](#вимоги-та-встановлення)
- [Використання CLI](#використання-cli)
- [API бібліотеки](#api-бібліотеки)
- [Тестування та якість](#тестування-та-якість)
- [Обмеження](#обмеження)
- [Структура репозиторію](#структура-репозиторію)
- [Документація](#документація)

## Як це працює

```text
директорія → Scanner → Knowledge Syntax Parser → Link Resolver → Graph Builder → Graph Model → Graph Analysis
                         (YAML frontmatter,
                          власний Markdown Parser,
                          wiki-посилання)
```

1. Scanner рекурсивно знаходить файли `.md` і читає їх у UTF-8.
2. Knowledge Syntax Parser відокремлює YAML frontmatter, передає решту тексту власному Markdown Parser і витягує wiki-посилання лише з текстових фрагментів (не з коду).
3. Link Resolver визначає ціль кожного посилання й надає йому статус `resolved`, `unresolved` або `ambiguous`.
4. Graph Builder створює вершину для кожного файлу та одне орієнтоване ребро для кожної пари нотаток, пов'язаних хоча б одним `resolved`-посиланням.
5. Graph Analysis виконує запити до графа.

Ідентифікатор нотатки (`NoteId`) — шлях від кореня директорії з розширенням `.md`, наприклад `CS/Algorithms.md`. Тому файли з однаковою назвою в різних папках — це різні вершини.

## Можливості

| Можливість                                                                             | Стан           | User stories  |
| -------------------------------------------------------------------------------------- | -------------- | ------------- |
| Рекурсивне сканування директорії, повідомлення про недоступні директорії               | реалізовано    | US-01         |
| YAML frontmatter (`title`, `aliases`, `tags`), діагностика помилок YAML                | реалізовано    | US-02         |
| Власний парсер підмножини CommonMark 0.31.2, wiki-посилання поза кодом                 | реалізовано    | US-02         |
| Орієнтований граф: вершина на файл, одне ребро на пару нотаток, петлі                  | реалізовано    | US-03         |
| Визначення цілей посилань за шляхом, назвою файлу, `title`, `aliases`                  | реалізовано    | US-04         |
| Перелік невизначених і неоднозначних посилань з кандидатами                            | реалізовано    | US-05         |
| Вхідні/вихідні зв'язки, найкоротший шлях, ізольовані нотатки, слабкі компоненти, цикли | реалізовано    | US-06 … US-10 |
| Інкрементальне оновлення `update()`                                                    | не реалізовано | US-11         |
| Власна Unicode-нормалізація NFC/NFD (Unicode 18.0.0), зіставлення назв після NFC       | реалізовано    | US-12         |
| Публічний API `SynoraEngine` та CLI `synora`                                           | реалізовано    | —             |
| Десктопний переглядач графа (`synora visualize`, Electron); допоміжний, поза MVP       | реалізовано    | —             |

Підтримуваний Markdown: абзаци, заголовки ATX (`#` … `######`), марковані (`-`, `*`, `+`) і нумеровані (`1.`, `1)`) списки з вкладеністю, fenced code blocks (` ``` `, `~~~`), indented code blocks, інлайн-код, посилання `[текст](адреса)` та екранування `\`. Таблиці, HTML, цитати, emphasis, setext-заголовки та посилання через визначення не розбираються й лишаються звичайним текстом.

Wiki-посилання: `[[Note]]`, `[[Folder/Note]]`, `[[Note|Label]]`, `[[Note#Heading]]`. Посилання в блоках коду та інлайн-коді ігноруються.

Визначення цілей: якщо ціль містить `/`, вона шукається за шляхом від кореня без `.md`; інакше — за назвою файлу, потім за `title`, потім за `aliases`, і пошук зупиняється на першому рівні, де знайдено кандидатів. Один кандидат дає `resolved`, жодного — `unresolved`, кілька — `ambiguous`. Шляхи, назви файлів, `title`, `aliases` і цілі посилань порівнюються після власної NFC-нормалізації (Unicode 18.0.0), тож `é` одним символом і `e` з комбінувальним наголосом збігаються; регістр враховується, а оригінальні назви й вміст нотаток не змінюються. Якщо після нормалізації на одному рівні збігаються кілька нотаток, посилання `ambiguous`.

## Вимоги та встановлення

- Робота з клоном репозиторію (`npm ci`, збірка, тести, `synora visualize`): Node.js 22.12 або новіший (перевірено на Node.js 24.13.1, npm 11.8.0). Цього потребують devDependencies, зокрема Electron 45 для десктопного переглядача. Вимогу задано в `devEngines` у `package.json`: npm 10.9+ зупиняє `npm ci` на старішому Node.js з помилкою `EBADDEVENGINES`.
- Скомпільована бібліотека та CLI з `dist/` самі по собі потребують Node.js 20 або новішого (`engines`); ця вимога не змінилася.

```bash
git clone git@github.com:AnnKuts/synora.git
cd synora
npm ci
npm run build
```

`npm run build` компілює `src/` у `dist/` і збирає десктопний переглядач у `dist/viewer/` (`npm run build:desktop`). Щоб команда `synora` була доступна в терміналі, після збірки виконайте `npm link`. Без цього CLI запускається як `node dist/cli.js`.

Повний сценарій для десктопного переглядача:

```bash
npm ci
npm run build
npm link
synora visualize ./examples/notes
```

Electron — devDependency, тож `synora visualize` працює з клону репозиторію (зокрема через `npm link`); пакет не публікується в npm. `npm ci` встановлює лише npm-пакет `electron`: Electron 45 не завантажує бінарник під час встановлення, а робить це під час першого запуску `synora visualize` (у терміналі з'явиться `Downloading Electron binary...`, потрібен доступ до мережі). Для неіснуючої директорії Electron не готується й нічого не завантажується. Якщо запуск неможливий, команда завершується з кодом `1` і пояснює причину:

- пакета `electron` немає — виконайте `npm ci` у репозиторії (Node.js 22.12+);
- бінарник не вдалося завантажити — перевірте мережу й виконайте `npx install-electron` у репозиторії;
- `dist/viewer/` не зібрано — виконайте `npm run build`.

## Використання CLI

```text
synora <command> <directory> [arguments]
```

| Команда                        | Що виводить                                                          |
| ------------------------------ | -------------------------------------------------------------------- |
| `build <directory>`            | кількість нотаток, ребер, посилань, проблемних посилань і діагностик |
| `notes <directory>`            | нотатки з `title`, `aliases`, `tags`                                 |
| `edges <directory>`            | орієнтовані ребра                                                    |
| `links <directory>`            | усі входження wiki-посилань і їхні статуси                           |
| `problems <directory>`         | невизначені та неоднозначні посилання з кандидатами                  |
| `path <directory> <from> <to>` | найкоротший орієнтований шлях між двома нотатками                    |
| `isolated <directory>`         | нотатки без вхідних і вихідних ребер                                 |
| `components <directory>`       | слабкі компоненти зв'язності                                         |
| `cycles <directory>`           | один орієнтований цикл або повідомлення, що циклів немає             |
| `visualize <directory>`        | відкриває граф у десктопному вікні (Electron)                        |
| `--help`, `-h`                 | довідка                                                              |

Приклади на нотатках із `examples/notes`:

```text
$ node dist/cli.js build ./examples/notes
Notes: 7
Edges: 5
Links: 7
Problem links: 2
Diagnostics: 0

$ node dist/cli.js problems ./examples/notes
[ambiguous] Index.md  [[Sorting#Quicksort|quicksort]]  candidates: CS/Sorting.md, Sorting.md
[unresolved] Index.md  [[Missing Note]]

$ node dist/cli.js path ./examples/notes Graph.md Index.md
Graph.md -> CS/Algorithms.md -> Index.md

$ node dist/cli.js path ./examples/notes Index.md Sorting.md
No path from Index.md to Sorting.md.

$ node dist/cli.js cycles ./examples/notes
Cycle: CS/Algorithms.md -> Index.md -> CS/Algorithms.md
```

`synora visualize <directory>` відкриває вікно з інтерактивним графом: вершини, орієнтовані ребра, ізольовані нотатки й петлі, деталі вибраної нотатки. Директорія може бути відносною (`.`) чи абсолютною, шляхи з пробілами беріть у лапки (`synora visualize "/path/to/my notes"`). Команда чекає, доки вікно не закриють, і повертає керування терміналу з кодом `0`; `Ctrl+C` теж закриває вікно (код `130`). Деталі — у [README переглядача](tools/graph-viewer/README.md).

Аргументи `<from>` і `<to>` — `NoteId`, тобто шлях відносно директорії з `.md` (`CS/Algorithms.md`, `"Missing note.md"`); шляхи з пробілами беріть у лапки.

Коди виходу: `0` — успіх, `1` — директорія недоступна, нотатки немає в графі або не вдалося запустити переглядач, `2` — неправильні аргументи.

Обмеження CLI: кожен виклик заново будує граф із директорії, нічого не зберігається між викликами; вивід лише текстовий, без форматів на кшталт JSON; інкрементального оновлення немає.

## API бібліотеки

```ts
import { SynoraEngine, UnknownNoteError } from 'synora';

const engine = new SynoraEngine();
await engine.build('./my-notes');

engine.getNotes(); // [{ id, path, fileName, title, aliases, tags }, ...]
engine.getEdges(); // [{ from: 'Index.md', to: 'Graph.md' }, ...]
engine.getLinks(); // усі входження зі status 'resolved' | 'unresolved' | 'ambiguous'
engine.getProblemLinks(); // лише unresolved та ambiguous, з candidates
engine.getDegree('Index.md'); // { inDegree, outDegree }
engine.findShortestPath('Graph.md', 'Index.md'); // NoteId[] або null
engine.getIsolatedNotes(); // NoteId[]
engine.getWeaklyConnectedComponents(); // NoteId[][]
engine.findCycle(); // NoteId[] (замкнений ланцюжок) або null
engine.getDiagnostics(); // помилки YAML frontmatter
```

Імпорт `from 'synora'` працює всередині репозиторію та в проєкті, підключеному через `npm link synora`; пакет не опубліковано в npm. Готовий приклад — [`examples/quick-start.mjs`](examples/quick-start.mjs), запуск після збірки: `node examples/quick-start.mjs`.

Поведінка API:

- Повторний `build()` повністю замінює попередній граф; якщо `build()` завершився помилкою, лишається граф останньої успішної збірки.
- Методи читання не змінюють граф і повертають копії даних.
- Запит про нотатку, якої немає в графі, кидає `UnknownNoteError`; недоступна директорія — `ScanError`.
- `update()` відхиляє виклик з `UnsupportedOperationError` і не змінює граф.
- `getDiagnostics()` додано понад API з дизайн-документа (§4.4), щоб зробити доступними помилки YAML.

## Тестування та якість

| Скрипт                  | Призначення                                           |
| ----------------------- | ----------------------------------------------------- |
| `npm test`              | усі тести Vitest (runtime і перевірка типів)          |
| `npm run typecheck`     | `tsc --noEmit` для бібліотеки, переглядача й Electron |
| `npm run build`         | компіляція в `dist/` і збірка десктопного переглядача |
| `npm run build:desktop` | лише десктопний переглядач у `dist/viewer/`           |
| `npm run test:coverage` | покриття коду (V8)                                    |
| `npm run test:mutation` | мутаційне тестування StrykerJS (лише `src/graph`)     |
| `npm run format:check`  | перевірка форматування Prettier                       |

Застосовані методи тестування (див. [стратегію тестування](docs/design/test-strategy.md)):

| Метод                  | Де застосовано                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unit testing           | Unit-тести компонентів із перевірками очікуваної поведінки, включно з повними результатами для ключових сценаріїв                                                                                                                                                                                                                                                                                      |
| Integration testing    | ланцюжок від сканування до аналізу на тимчасових директоріях; публічний API; CLI, зокрема скомпільований                                                                                                                                                                                                                                                                                               |
| Property-based testing | fast-check: інваріанти графа, послідовності операцій над Graph Model, інваріанти позицій Markdown Parser; ідемпотентність NFC/NFD і тотожності NFC(NFD(s)) = NFC(s), NFD(NFC(s)) = NFD(s)                                                                                                                                                                                                              |
| Differential testing   | Markdown Parser проти commonmark.js 0.31.2 на офіційних прикладах специфікації; Graph Analysis проти незалежних оракулів (Floyd–Warshall, Kahn, union-find); Link Resolver проти еталонної реалізації з лінійним пошуком; Unicode Normalization проти `NormalizationTest-18.0.0.txt` і проти `String.prototype.normalize()` лише в тестах, з урахуванням версії Unicode середовища за `DerivedAge.txt` |
| Metamorphic testing    | перейменування й перестановка вершин, обернення ребер, зміна стилю переносу рядків, додавання коду з wiki-подібним текстом                                                                                                                                                                                                                                                                             |
| Mutation testing       | StrykerJS лише для `src/graph`                                                                                                                                                                                                                                                                                                                                                                         |

Ще не застосовано: порівняння інкрементального оновлення з повною перебудовою (US-11), мутаційне тестування поза `src/graph`; fuzz-тестування обмежене property-тестами парсера на довільних рядках.

Результати останнього запуску:
<img width="905" height="145" alt="Screenshot 2026-11-22 at 23 51 42" src="https://github.com/user-attachments/assets/ec4c513a-af8e-44c6-ab91-6517b2ed843e" />

## Обмеження

- US-11 не реалізовано: інкрементальне оновлення.
- Дані Unicode читаються з `data/ucd/18.0.0/` під час першої нормалізації; каталог `data/` має бути поруч із `dist/` або вище за ним (так у репозиторії та в пакеті).
- Wiki-подібний текст усередині HTML-коментарів і тегів (`<!-- [[x]] -->`) зараз витягується як посилання, бо HTML не входить до підтримуваної підмножини Markdown.
- Ціль із розширенням чи початковим слешем (`[[CS/Note.md]]`, `[[/CS/Note]]`) не нормалізується й лишається `unresolved`.

## Структура репозиторію

```text
src/
  scanner/     пошук і читання файлів .md
  markdown/    власний Markdown Parser (блоки, інлайн, AST)
  knowledge/   frontmatter і витягування wiki-посилань
  resolver/    Link Resolver
  graph/       Graph Model, Graph Builder, Graph Analysis
  engine/      SynoraEngine (публічний API)
  cli/         CLI synora
  types/       публічні типи API
  unicode/     власна нормалізація NFC/NFD і читання таблиць Unicode
data/ucd/      офіційні файли Unicode 18.0.0 і ліцензія Unicode
tests/         тести Vitest за компонентами
tools/graph-viewer/  переглядач графа (React, Cytoscape.js) і оболонка Electron
examples/      приклад нотаток і quick-start.mjs
docs/          дизайн-документація
```

## Документація

- [Документація проєкту](docs/README.md)
- [Дорожня карта дизайн-документації](docs/design/README.md)
- [Вимоги](docs/design/requirements.md) · [Специфікація синтаксису](docs/design/syntax.md) · [Архітектура](docs/design/architecture.md) · [Стратегія тестування](docs/design/test-strategy.md)
