# Synora

Synora — бібліотека на TypeScript, яка будує орієнтований граф знань із Markdown-нотаток: сканує директорію, розбирає YAML frontmatter і власну підмножину CommonMark, витягує wiki-посилання `[[...]]`, визначає їхні цілі та аналізує отриманий граф.

## Вимоги та встановлення

- Node.js 20 або новіший, npm.

```bash
git clone git@github.com:AnnKuts/synora.git
cd synora
npm install
```

## Команди

```bash
npm run build          # компіляція в dist/
npm test               # Vitest: runtime- і type-level тести
npm run typecheck      # tsc --noEmit
npm run test:coverage  # покриття коду
npm run format:check   # Prettier
```

## Способи використання

| Що                          | Для чого                                      | Як запустити                         |
| --------------------------- | --------------------------------------------- | ------------------------------------ |
| Бібліотека (`SynoraEngine`) | виклики з власного TypeScript/JavaScript-коду | `import { SynoraEngine } from '...'` |
| CLI `synora`                | швидкі запити з терміналу                     | `node dist/cli.js …` або `synora …`  |
| `examples/quick-start.mjs`  | готовий приклад використання бібліотеки       | `node examples/quick-start.mjs`      |

### Бібліотека

```js
import { SynoraEngine } from '../dist/index.js';

const engine = new SynoraEngine();
await engine.build('examples/notes');

engine.getNotes(); // нотатки з метаданими title, aliases, tags
engine.getEdges(); // [{ from: 'Index.md', to: 'Graph.md' }, ...]
engine.getProblemLinks(); // невизначені та неоднозначні посилання з кандидатами
engine.findShortestPath('Graph.md', 'Index.md'); // ['Graph.md', 'CS/Algorithms.md', 'Index.md']
```

Повний приклад — `examples/quick-start.mjs` (після `npm run build`: `node examples/quick-start.mjs`).

Ідентифікатор нотатки (`NoteId`) — шлях від кореня директорії з розширенням `.md`, наприклад `CS/Algorithms.md`. Запит про нотатку, якої немає в графі, кидає `UnknownNoteError`; помилки сканування — `ScanError`. `getDiagnostics()` повертає помилки YAML frontmatter (розширення понад API §4.4).

### CLI

```bash
npm ci
npm run build
node dist/cli.js build ./examples/notes
```

Щоб команда `synora` була доступна в терміналі: `npm link` (після `npm run build`).

```bash
synora build ./my-notes                 # кількість нотаток, ребер, посилань, проблем, діагностик
synora notes ./my-notes                 # нотатки з title, aliases, tags
synora edges ./my-notes                 # орієнтовані ребра
synora links ./my-notes                 # усі входження wiki-посилань і їхні статуси
synora problems ./my-notes              # невизначені та неоднозначні посилання
synora path ./my-notes A.md B.md        # найкоротший орієнтований шлях
synora isolated ./my-notes              # нотатки без зв'язків
synora components ./my-notes            # слабкі компоненти зв'язності
synora cycles ./my-notes                # один орієнтований цикл, якщо є
synora --help
```

Приклад виводу для `examples/notes`:

```text
$ node dist/cli.js problems ./examples/notes
[ambiguous] Index.md  [[Sorting#Quicksort|quicksort]]  candidates: CS/Sorting.md, Sorting.md
[unresolved] Index.md  [[Missing Note]]
```

Кожен виклик CLI заново будує граф із вказаної директорії; між викликами нічого не зберігається, інкрементального оновлення немає. Коди виходу: `0` — успіх, `1` — директорія недоступна або нотатки немає в графі, `2` — неправильні аргументи.

## Стан функціональності

| Функціональність                                                                | Стан        | User stories  |
| ------------------------------------------------------------------------------- | ----------- | ------------- |
| Сканування директорії                                                           | реалізовано | US-01         |
| YAML frontmatter, wiki-посилання, власний парсер підмножини CommonMark          | реалізовано | US-02         |
| Побудова графа, проблемні посилання                                             | реалізовано | US-03, US-05  |
| Визначення цілей посилань (шлях, назва файлу, title, aliases)                   | частково    | US-04         |
| Вхідні/вихідні зв'язки, найкоротший шлях, ізольовані нотатки, компоненти, цикли | реалізовано | US-06 … US-10 |
| Інкрементальне оновлення `update()`                                             | відкладено  | US-11         |
| Unicode-нормалізація NFC/NFD                                                    | відкладено  | US-12         |

- US-04 частково: назви порівнюються як точні рядки; канонічно еквівалентні Unicode-записи ще не збігаються (AC-04.5).
- `update()` відхиляє виклик з `UnsupportedOperationError` і не змінює граф.
- Markdown-парсер підтримує лише підмножину, описану в специфікації (абзаци, заголовки ATX, списки, fenced та indented code, інлайн-код, посилання, екранування); таблиці, HTML, цитати тощо лишаються звичайним текстом.

## Документація

- [Документація проєкту](docs/README.md)
- [Дорожня карта дизайн-документації](docs/design/README.md)
- [Вимоги](docs/design/requirements.md), [синтаксис](docs/design/syntax.md), [архітектура](docs/design/architecture.md), [стратегія тестування](docs/design/test-strategy.md)

## Ліцензія

[MIT](LICENSE)
