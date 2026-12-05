# AGENTS.md — правила параллельной работы

Два кодовых агента работают **одновременно**. Папка проекта — git-репозиторий,
каждый агент сидит в своём git worktree (см. `setup-worktrees.cmd`). Worktree
изолирует файлы, но не отменяет правила ниже — они нужны, чтобы при слиянии
веток не появилось конфликтов.

## Где кто работает

| Агент | Директория worktree | Ветка | Порт |
| --- | --- | --- | --- |
| A | `%USERPROFILE%\void-wt\agent-a` | `agent-a` | 3001 |
| B | `%USERPROFILE%\void-wt\agent-b` | `agent-b` | 3002 |
| ты (слияние) | `...\void messenger` | `main` | 3000 |

Запуск сервера из своей папки: `run.cmd` (уже содержит свой `PORT`).
Никогда не запускай сервер из чужого worktree.

## Разделение файлов — источник конфликтов

Рабочий код лежит в **двух** файлах. Каждый закреплён за одним агентом, второй
в свой файл не заходит.

| Файл | Владелец | Что там |
| --- | --- | --- |
| `client/index.html` | **агент A** | вся разметка + весь инлайн-`<script>` в конце файла |
| `server.js` | **агент A** | транспорт: поле `user_flag` в `connected_users` |
| `client/css/style.css` | **агент B** | все стили, один файл |

`server.js` закреплён за A, потому что UUI-003 требует передавать выбранный флаг
в событии `new user`. Агент B в `server.js` не заходит.

`client/index.html` подключает только `css/style.css`. Файлы `css/base.css`,
`css/components.css`, `css/screens.css`, `css/tokens.css` — мёртвые остатки
статической вёрстки, **не подключаются**, править их нельзя.

Оба файла-владельца меняются синхронно по контракту классов ниже. Если агенту
нужно изменение в чужом файле — он не правит его, а пишет в отчёт задачи;
изменение вносит владелец файла.

## Контракт классов (соблюдать обоим)

Новое окно ввода имени (вместо `prompt()`):

```html
<div class="namer" id="namer" hidden>
  <div class="namer__card">
    <h2 class="namer__title">Как вас зовут?</h2>
    <input class="namer__input" id="namer-input" maxlength="24" autocomplete="off">
    <p class="namer__error" id="namer-error" hidden></p>
    <button class="namer__submit" id="namer-submit">Войти</button>
  </div>
</div>
```

A отвечает за разметку и `id`, B — за селекторы `.namer*`. Имена `id` менять
нельзя: на них ссылается JS.

UUI-003, выбор флага страны. Разметка внутри `.namer__card`:

```html
<p class="namer__label">Выберите страну</p>
<div class="namer__flags" id="namer-flags"></div>
```

Кнопка флага: `button.namer__flag[data-code=RU]`, внутри
`span.namer__flag-ico` (JS подставляет эмодзи из `data-code`). Выбор помечается
классом `.is-selected`. У уже вошедших флаг рендерится как
`span.flag` перед именем — в `.me__name`, `.user__name` и `.msg__author`.
A отвечает за `data-code`, `is-selected` и подстановку эмодзи, B — за селекторы
`.namer__label`, `.namer__flags`, `.namer__flag`, `.namer__flag-ico`,
`.namer__flag.is-selected`, `.flag`.

Удаление нерабочего экрана редактирования: A убирает `#composer-context` и
комментарий `.msg--editing`, B убирает селекторы `.composer__context*` и
`.msg--editing` из `style.css`.

## Не менять никому

- `package.json`, `package-lock.json` — зависимости общие.
- `TASKS.md`, `PLAN.md`, `AGENTS.md` — правит только человек.
- `npm install` / `npm update` не запускать: зависимости уже поставлены,
  общая блокировка `package-lock.json` даст конфликт. Ставить зависимости
  можно только `npm ci` из своего worktree и только один раз.

## Проверка перед сдачей

1. `git status` — изменены только файлы твоего владельца.
2. Сервер поднят на **своём** порту, страница открыта, консоль без ошибок.
3. `git add <только свои файлы>` — не `git add -A`.
4. `git commit`, ветку не переименовывать, `main` не трогать, `git push` нет.

Слияние в `main` делает человек по очереди: сначала A, потом B, второй после
первого (иначе оба полезут в один файл).
