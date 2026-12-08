# Техническая основа

## Стек
- **TypeScript + Vite 6** — сборка и dev-сервер.
- **Preact 10** — интерфейс (JSX, хуки). Состояние интерфейса — простой `Store` с подпиской (`src/game/Store.ts`).
- **WebGL2** — карта (свой шейдер, без движков).
- **Web Worker** — симуляция отдельно от отрисовки.
- **Шрифт** Roboto Condensed — локально из `@fontsource` (игра работает офлайн).
- Позже: **Tauri** для десктопа (Windows), WebSocket-сервер хоста для LAN.

## Команды
| Команда | Что делает |
| --- | --- |
| `npm install` | установить зависимости |
| `npm run dev` | запустить игру в браузере (http://localhost:5173) |
| `npm run build` | проверка типов + сборка в `dist/` |
| `npm run typecheck` | проверка типов (браузерная часть + сервер) |
| `npm run mapgen` | пересобрать карту (нужен Python + `tools/mapgen/requirements.txt`) |

## Структура
```
AI/                    документация для Claude (этот файл и др.)
public/map/            данные карты (генерируются tools/mapgen)
  terrain.jpg          подложка-рельеф 6144×2912, без политических цветов
  provinces.png        текстура номеров провинций: id = R + G*256, 0 = ничего
  map.json             провинции: имя, суша/море, местность, центр, соседи, население, ресурс
  scenarios/264bc.json страны (id, имя, цвет, столица) и владельцы провинций
src/
  main.tsx             точка входа
  data/types.ts        общие типы (в т.ч. сообщения симуляция ↔ интерфейс)
  data/config.ts       баланс и справочники: скорости, тиков в году по эпохам, экономика, русские названия
  data/load.ts         загрузка карты; номера провинций читаются без цветокоррекции
  game/Game.ts         связка: камера, рендер, ввод, воркер, состояние интерфейса
  game/Store.ts        хранилище состояния интерфейса + хук useStore
  render/Camera.ts     камера: пан, зум к курсору, повтор карты по X
  render/MapRenderer.ts WebGL2-рендер карты
  render/shaders.ts    шейдер: раскраска по владельцу, границы провинций/стран, выделение
  render/Labels.ts     подписи стран (Canvas2D поверх карты), поворот по главной оси
  sim/Simulation.ts    ядро симуляции: экономика, армии, движение, бои, осады, войны, мир
  sim/battle.ts        боевая модель (чистые функции) + прогноз Монте-Карло и факторы
  sim/path.ts          поиск пути (A* с оценкой по расстоянию для суши, Дейкстра для флота; учитывает проливы; предел глубины)
  sim/ai.ts            ИИ стран
  sim/rng.ts           детерминированный ГСЧ (mulberry32)
  sim/worker.ts        игровой цикл в Web Worker, приём команд, рассылка изменений
  data/units.ts        классы войск, поколения, параметры боя/движения/осады
  render/ArmyLayer.ts  армии, пути, осады, бои поверх карты + попадание кликом
  ui/App.tsx           интерфейс в стиле D
  ui/Icons.tsx         иконки и флаг
  audio/Sound.ts       звук: движок Web Audio, громкость (localStorage wow.sound), музыка по эпохе и войне/миру
  audio/synth.ts       синтезированные эффекты (SfxId → рецепт)
  audio/events.ts      какое событие игры каким звуком (только касающиеся игрока)
  ui/style.css         стили интерфейса
server/room.ts         комната сетевой игры: лобби, авторитетная симуляция, рассылка, проверка прав (PLAYER_CMDS) — общая для LAN и онлайна
server/lanServer.ts    LAN-сервер (Node, ws внутри Vite): одна комната, хост — игрок с этого компьютера
server/online.ts       онлайн-сервер (Bun + Hono): комнаты по коду, /api/room, /api/status, статика dist/
tools/online/          выкладка на VDS: deploy.sh, run.sh (сторож), vhost Caddy, systemd-юнит
  src/net/protocol.ts  протокол LAN: ServerMsg / ClientMsg
  src/game/SimLink.ts  связь с симуляцией: WorkerLink (одиночная) / NetLink (WebSocket, автопереподключение)
  src/sim/runner.ts    игровой цикл + обработка команд, общий для воркера и сервера
  src/game/saves.ts    слоты сохранений (localStorage), файл JSON
  src/ui/flags.ts      узоры флагов стран (SVG и canvas)
  src/data/tech.ts     дерево технологий, Mods, techCost
  src/data/buildings.ts постройки, слоты, правила ресурсов
  src/ui/Economy.tsx   окна «Наука» и «Экономика», постройки города
  src/sim/naval.ts     флот: верфи, движение по морю, морские бои, погрузка/высадка, блокада, ИИ-флот
  src/sim/rulers.ts    правители: форма правления, смерть и наследование, легитимность, выборы, личное командование
  src/data/ships.ts    поколения кораблей и параметры флота (NAVAL)
  src/data/rulers.ts   формы правления, архетипы, черты, имена по культурам, великие правители
  src/ui/Fleet.tsx     панель флота и верфь
  src/ui/Rulers.tsx    окна «Власть» и «Выборы»
  tools/tests/         тесты симуляции (npx tsx …), см. tools/tests/README.md
  src/sim/diplomacy.ts дипломатия: отношения, мнение, угроза, договоры, оценка предложений, вступление в войны, коалиции, ежегодный ход
  src/ui/Diplomacy.tsx окно «Дипломатия»: список стран, предложения, действия с оценкой
  src/data/cities.ts   уровни городов (CITY_LEVELS), рост, основание, разграбление — числа и общие формулы (симуляция + интерфейс)
  src/sim/cities.ts    города: начальные уровни, рост/упадок раз в год, закладки новых городов, разграбление, городской ИИ
  src/data/colonies.ts цены и сроки колонизации, доля дохода колонии
  src/sim/colonies.ts  освоение ничейной земли: расширение рядом со своими или колония (с технологией)
  src/sim/command.ts   мульти-выделение, корпуса, приказы (оборона/наступление/осада региона/фронт), мобилизация
  src/ui/Cities.tsx    город в панели провинции: уровень и рост, «Основать город», «Разграбить», подсказка колонизации
  src/ui/Command.tsx   панель группы армий, блок корпуса в панели армии, окно «Армия»
  src/ui/TechTree.tsx  окно «Наука»: дерево технологий (раскладка buildLayout — один раз, иконки TECH_ICON, цвета веток)
tools/mapgen/          генератор карты (Python): generate.py, scenario_264bc.py, данные Natural Earth 110m; scenarios.ts — сценарии 1100 и 1914 г.
  src/data/scenarios.ts список сценариев, applyScenario (имена городов сценария на карте)
```

## Как устроена карта
- Проекция Миллера, 6144×2912 px, широты от 80° с.ш. до 58° ю.ш. По X карта повторяется.
- ~2725 сухопутных провинций + 420 морских зон. Номера суши 1..landCount, затем моря.
- Провинции — диаграмма Вороного с релаксацией Ллойда и «рваными» границами (искажение координат шумом). Плотность выше в Старом Свете.
- Рельеф синтетический: хребты заданы ломаными в `generate.py` (RIDGES), плато — прямоугольниками (PLATEAUS), биомы — по зонам (DESERTS, STEPPE, JUNGLE) и широте.
- Владельцы в сценарии задаются «ядрами» стран (точка + радиус): античность — `scenario_264bc.py` (вместе с картой, `npm run mapgen`), остальные сценарии — `tools/mapgen/scenarios.ts` (`npm run mapgen:scenarios`, читает готовый map.json и не меняет его).
- **Сценарии** (`public/map/scenarios/<id>.json`, список — `src/data/scenarios.ts`): страны (`short`, доп. `techs`, `gov`), владельцы, `places` (провинция → имя города сценария), `relations`, `treaties`, `focus` (камера в меню), `era` (старт: все технологии прошлых эпох — `Simulation.startTechs`). `applyScenario(map, sc, base)` ставит имена городов и `city`, затем имена морей; клиент держит исходные имена (`LoadedMap.base`) и меняет сценарий без перезагрузки (`Game.setScenario`). LAN-сервер читает map.json заново для каждого сценария; сценарий партии — в сообщении `lobby.scenario`, хост меняет его командой `scenario`. Сохранение хранит `scenarioId`. Тесты: `$env:SCENARIO='1914'; npm run test:world`.
- Имена: ~160 исторических мест; остальные провинции — «Регион N» (заглушки, заменить позже).
- Шейдер: номер провинции → таблица владельцев (текстура 4096×2: цвет / номер страны). Смена владельца = обновление маленькой текстуры, карта перекрашивается мгновенно.

## Проливы
У провинции в `map.json` может быть поле `straits` — соседи через узкий пролив (считается в mapgen, STRAIT_PX = 40). Путь, ИИ и прогноз их учитывают; армия после переправы получает флаг `crossed` (штраф в бою).

## Симуляция
- Тик — минимальный шаг. Скорости 1–5 = 1/2/4/8/16 тиков в секунду (`SPEED_TPS`).
- Сжатие времени: календарь идёт со скоростью `CAL_RATE[эпоха мира]` календарных лет за игровой год (config.ts), с ускорением/замедлением к `ERA_START_YEAR`.
- Доход считается в год и начисляется долями каждый тик.
- Воркер присылает `snapshot` после тиков (страны, армии, бои, осады, войны), `map` при смене владельцев/оккупации, `events` (бои, захваты, войны, мир) и `forecast` по запросу.
- Все команды игрока (`move`, `recruit`, `merge`, `declareWar`, `offerPeace`…) несут поле `country` — для будущей сетевой игры.
- Владение и контроль разделены: `owners` — чья провинция, `controllers` — кто её сейчас оккупирует (на карте — штриховка цветом оккупанта).
- Для LAN: хост держит Simulation, клиенты шлют команды (тип `ToSim`) и получают снимки.

## Известные ограничения прототипа
- Береговые линии из Natural Earth 110m — грубые; позже заменить на 50m.
- Имена большинства провинций — заглушки.
- Ресурсы и население расставлены случайно по местности.

## LAN
- `npm run dev` поднимает и игру, и LAN-сервер (`/lan` на порту 5173, `server.host: true` — доступно в локальной сети).
- Поток: меню → «Игра по сети» → `hello{name}` → лобби (`lobby{players, addresses}`) → `pick{country}` → хост `start` → сервер создаёт `SimRunner`, рассылает `sim{FromSim}` всем.
- Клиент шлёт `cmd{ToSim}`; сервер пропускает только команды игрока (move, stop, merge, recruit, declareWar, offerPeace, answerPeace, forecast) и команды времени от хоста; `country` подставляет сам.
- `reset` (хост) — все клиенты перезагружаются и автоматически входят в лобби.
- Изменения кода симуляции на сервере применяются только после перезапуска `npm run dev`.
- Тест двух игроков: два окна браузера на одном компьютере с разными именами.

## Города
- `map.json`: у провинции `city: true` (исторические места + столицы). Симуляция держит `cities` (+ все столицы) и `region` — к какому городу тянется сельская провинция (BFS по провинциям той же страны, с проливами). Пересчёт при смене владельцев.
- Снимок содержит `cities` и `capitals` — интерфейс рисует значки ■/★ и названия городов при зуме ≥ 2.

## Сохранения
- Формат `SaveGame { version: 1, name, savedAt, scenarioId, year, players, sim }`, где `sim` — `SimSaveData` (Simulation.ts).
- Одиночная игра: `players = { "": страна }`. LAN: `players = { имя игрока: страна }`.
- При добавлении новых полей в Simulation — дописывать их в toSave/fromSave, иначе они потеряются при загрузке.

## Экономика и наука
- `CountryState`: `era`, `techs`, `research`, `resources` (число провинций с ресурсом), `gens` (поколение войск по классам).
- `Simulation.mods(country)` — кэш модификаторов, сбрасывается в `recomputeIncome()` (вызывать после любой смены владельцев/технологий/построек).
- Армия: `gen: { inf, cav, ranged }` — может быть дробным; характеристики — `genStats()` (интерполяция).
- Новые поля симуляции обязательно добавлять в `toSave/fromSave` (там же «миграция» старых сохранений: недостающие поля заполняются по умолчанию).

## Дипломатия
- Состояние в Simulation: `relBase` (Map, ключ «a|b» по алфавиту), `treaties: Treaty[]` (kind: pact/alliance/trade/vassal; у vassal `a` — сюзерен, `b` — вассал), `pendingProposals`, `coalitions`, `giftUntil`; у CountryState — `threat`, `traded`. Всё это в toSave/fromSave (с миграцией).
- Функции в sim/diplomacy.ts работают над Simulation (как ai.ts): `evaluate()` → `DiploPreview` (шанс и причины; значение −999 = жёсткий отказ), `act()`, `answer()`, `onWar()` (разрыв пакта, вступление союзников/коалиции), `yearly()`.
- Вассалы (плейтест 7): `syncVassals()` — вассал вступает во все войны сюзерена (вызывается в `onWar`, `joinWar`, `sign('vassal')`); `vassalStep()` раз в 12 тиков — снимает союзы вассалов, мирит вассала с сюзереном/его союзниками, затем `syncVassals`; `separatePeaceBlock()` — отдельный мир вассала запрещён (`Simulation.offerPeace`); `Simulation.makePeace` заключает мир и за вассалов обеих сторон. В UI — `Game.warBlock()` (зеркало `diplomacy.warBlock` по снимку), `Game.overlordOf/vassalsOf`. Новых полей состояния нет.
- Команды ToSim: `diplo`, `answerProposal`, `diploPreview` (ответ приходит сообщением `diploPreview`), у `offerPeace` — флаг `vassal`. Все добавлены в PLAYER_CMDS LAN-сервера (теперь `server/room.ts`).
- Снимок: `treaties`, `opinions[игрок][страна]` (кэш 12 тиков, сброс `invalidateOpinions()`), `coalitions`, `proposals`.
- **useStore** (game/Store.ts) всегда возвращает `store.get()`, а не локальную копию: раньше терялись обновления, пришедшие до подписки в useEffect (кнопки дипломатии висели на «оценка…»).

## Эпохи
- `GAME_YEAR = 48` (config.ts) — игровой год для всех годовых величин; `sim.ticksPerYear` возвращает его. Календарь — `sim.calRate` (геттер, без состояния).
- Календарь: `sim.calUnits` (в 1/1536 года, целые приращения) и `sim.worldEra` (`updateWorldEra()` при смене эпохи и загрузке). В снимке — `worldEra` и `calRate`; год — из calUnits, сезон — из tick % GAME_YEAR. `hasPerson(gov)` (data/rulers.ts) — есть ли живой правитель (не none/council/chief). В сохранении — `calUnits` (старые сохранения: по tick).
- Поколения: `availGen(cls, gen, resources)` — лучшее доступное с учётом `needs`; `recruitOffer()` — поколение и цена (медь, каучук); `upgradeTargets()` — до чего перевооружаться; `missingFor()` — подсказка «Танки: нужна нефть». Всё в data/units.ts, общее для симуляции и интерфейса. В симуляции — `recruitGen()`.
- `techMods(techs)` (tech.ts) и `slotsFor(isCapital, techs)` (buildings.ts) — общие для интерфейса; в симуляции слоты считаются через кэш `mods()`.
- Постройка с `upgradeOf` при завершении заменяет базовую в списке города; `buildBlock` требует базовую и не считает место.
- `ECONOMY.eraYield[эпоха]` — множитель золота/производства/науки провинции (Simulation.provinceIncome и Game.provinceIncome).
- Тесты: test/eras.ts (прогон N лет с эпохами), test/mksave.ts (сохранение поздней эпохи для браузера), test/lsave.ts (детерминизм после загрузки поздней эпохи).

## Флот
- `sim.fleets: Map<id, Fleet>`; `Fleet.zone` — морская зона (id > landCount) или порт (прибрежная провинция суши). Армии на борту лежат в `Fleet.cargo` и **удалены из `sim.armies`** — поэтому все старые циклы по армиям их не видят. Содержание флота и груза добавляется в `recomputeIncome` через `naval.fleetUpkeep`.
- Путь флота — тот же `findPath` с параметром `links` (только морские зоны + конечный порт).
- Тик: `naval.navalStep` сразу после `moveArmies`: верфи → движение (по прибытии `landAt` → высадка) → морские бои → мораль → блокады (раз в 12 тиков, `sim.blockaded`, учитывается в `provinceIncome`).
- Команды ToSim: `buildShips`, `fleetMove`, `fleetStop`, `embark`, `unload`. Интерфейс: плашки флотов рисует `ArmyLayer.drawFleets`, в `hits` у флотов **отрицательный id** (Game.selectFleet).
- Имена морских зон «Воды у …» задаются в `data/load.ts → nameSeas()` (только для интерфейса, в map.json остаётся «Море N»).

## Правители
- В `CountryState`: `gov`, `ruler`, `heir`, `legitimacy`, `legacy`, `nextElection`, `shipGen`. Модификаторы правления добавляются в `Simulation.mods()` через `rulers.applyGovMods` (кэш сбрасывается в `recomputeIncome`). Мнение о стране — `rulers.rulerOpinion` в `diplomacy.opinion`.
- `rulers.rulersStep` каждый тик (бонус `Army.lead` для армии правителя, срок выборов), `rulers.rulersYearly` раз в игровой год (возраст, смерть, наследник, легитимность, смута, выборы, ИИ). `updateGov` вызывается и сразу после технологии с `feature`.
- `Simulation.onArmyLost(id, destroyed)` вызывается при поражении/уничтожении армии — шанс гибели правителя.
- Команды ToSim: `leadArmy`, `heirFocus`, `setGov`, `elect`. Выборы игрока — `sim.elections` в снимке; интерфейс открывает окно сам.
- Всё новое — в `toSave/fromSave` (fleets, shipTraining, navalIds, blockaded, navalLosses, elections, greatsUsed; у стран — `rulers.initCountry` как миграция).

## Города, колонии, корпуса (2026-11-19)
- Состояние в `Simulation`: `cityLevel`, `cityGrowth`, `founding` (закладки), `sacked` (тик грабежа), `colonies`, `corps`, `nextCorpsId`, `corpsCounter`. Всё в `toSave/fromSave`; старые сохранения: уровни городов выставляются по населению (`cities.initLevels`), остальное — пустое.
- Снимок: `cityLevels`, `cityGrowth`, `regionSize` (сельских провинций в округе), `founding`, `sacked`, `colonies`, `corps`. У `Siege` — `note` (почему освоение ничейной земли стоит). У `Army` — `joinTo` (идёт на соединение), `manualUntil` (ручной приказ — корпус не трогает). У `Training` — `corps` (отряд мобилизации).
- Плейтест 3: команды `disbandMany`, `disbandFleet` (naval.disbandFleet) — в PLAYER_CMDS; `setPaused` — в ANY_CMDS (любой игрок), `setSpeed` — только хост. В UI — `Game.notice()`/`notices`: важные уведомления, которые висят до закрытия (в отличие от `toast`). `diplomacy.defenderSide`/`willJoinDefender` — кто вступится за обороняющегося.
- Команды ToSim (все в PLAYER_CMDS): `foundCity`, `sack`, `moveMany`, `stopMany`, `mergeArmies`, `createCorps`, `corpsAdd`, `corpsRemove`, `disbandCorps`, `corpsOrder`, `corpsTemplate`, `renameCorps`. Команды `move`/`stop` ставят армии `manualUntil`.
- `command.commandStep(sim)` — в начале каждого тика: соединение армий (joinTo), раз в 4 тика — приказы корпусов, раз в 12 — мобилизация. Корпус только раздаёт обычные `orderMove`, бои и осады — общие.
- `sim.mergeList(armies)` — слияние конкретных армий (корпус и правитель-командующий переходят к главной: `command.onMerged`); `split` вызывает `command.onSplit`.
- `sim.recruit(..., opts)` — `costMul` (наценка мобилизации) и `corps` (куда пойдёт отряд). Отряды мобилизации не шлют событий `recruited`.
- `orderMove(country, army, target, safeOnly, limit)` — `limit` ограничивает глубину поиска пути (ИИ для ближних целей — 250, ИИ вообще — 1500, игрок — 6000).
- Тесты: `npm run test:cities` (основание, разграбление, расширение, колония), `npm run test:corps` (объединение, корпус, мобилизация, фронт, осада, «нет пути», детерминизм).

## Онлайн-сервер (Bun + Hono, 2026-12-08)
- Игра в интернете: **https://war.bralin.kz** (VDS). Логика комнаты одна на LAN и онлайн — `server/room.ts` (`Room.connect(conn, local)` → `{message, close}`; `Conn` — `send`, `open`). `lanServer.ts` — переходник для `ws` в Vite, `online.ts` — для Bun.
- Клиент онлайн-сборки: `npm run build:online` (`VITE_ONLINE=1` → `protocol.ONLINE`). В меню вместо LAN — «Создать комнату» (`POST /api/room` → `{code}`) и «Код комнаты» + «Войти»; ссылка `/?room=КОД` подставляет код. `NetLink` подключается к `/lan?room=КОД`; закрытие с кодом 4404 — комнаты нет, без переподключения. В лобби — код и ссылка «Пригласить» (`lobby.room`), «Выйти из комнаты». Код и имя — в `sessionStorage wow.room` для автовхода после `outdated`/«Новой игры».
- Хост комнаты — первый вошедший (создатель); если хост ушёл из лобби — следующий. Игроков до 8. Пустое лобби удаляется через 10 мин, начатая партия без игроков — через 3 ч (можно вернуться под своим именем).
- Лимиты (VDS: 1 ядро, ~0,5 ГБ): комнат до 3 (`MAX_ROOMS`, по умолчанию 4, на VDS `run.sh` ставит 3), новые комнаты не создаются при памяти процесса > 420 МБ, с одного адреса — не больше 5 комнат за 10 мин. Замер: партия 1914 на скорости 5 — ~55% ядра, ~30 МБ памяти, ~650 КБ/с JSON игроку до сжатия (WebSocket со сжатием permessage-deflate).
- Номер сборки: плагин в `vite.config.ts` кладёт `dist/build.txt`, сервер читает его при старте.
- Сервер собирается в один файл `bun build server/online.ts --target=bun` (0,5 МБ, без node_modules). VDS: `/var/www/worldofwar/{dist, online.js, run.sh, logs/}`, Bun — `~/.bun/bin/bun` пользователя claude, порт 127.0.0.1:8787. Caddy (`/etc/caddy/vhosts/war.bralin.kz.conf`, копия — `tools/online/`): статика из `dist/` сам, `/lan*` и `/api/*` — на Bun. Процесс держит cron пользователя claude (`@reboot` и каждые 2 мин `run.sh` — запускает, если `/api/status` не отвечает), `nice 5`. Systemd-юнит — `tools/online/worldofwar-online.service` (ставит владелец).
- Выложить новую версию: `npm run deploy:online` (сборка, rsync, перезапуск). **Перезапуск обрывает идущие партии** — комнаты живут в памяти.
- Тест: `npm run build:online && npm run test:online` (поднимает сервер сам: комнаты, лимит, 4404, лобби, хост, outdated, имя занято, скорость только у хоста, мусорные сообщения, переподключение).

## LAN: проверка версии (2026-11-19)
- Плейтест: у второго игрока была старая версия интерфейса (старая вкладка сама переподключилась к новому хосту / кэш). Теперь `vite.config.ts` при каждом запуске задаёт номер сборки `VITE_BUILD` (клиенту — через `import.meta.env`, серверу — параметром `attachLan(..., build)`). Клиент шлёт его в `hello`; не совпал — сервер отвечает `outdated` (новый клиент перезагружается сам, один раз, и снова входит в лобби) и `error` с текстом «обновите страницу (Ctrl+F5)» для совсем старых клиентов. В лобби такой клиент не попадает.

## Блок 2026-11-20 (темы плейтеста 3)
Новые модули работают над `Simulation` (как diplomacy.ts); всё новое состояние — в `toSave/fromSave` с миграцией (в старых сохранениях — пусто/выключено).
- `src/sim/colonies.ts` — освоение очередью (`settleQueue`, `settleProgress`, `settleNote` — не сохраняется), дальняя колония армией, `coloniesYearly` (колония → своя земля, `colonyYears`), автопоселения (`Founding.auto`), колониальная пехота (`Training.colonial`, 600 чел.). Команды `settle`, `unsettle`, `recruitColonial`.
- `src/sim/exhaustion.ts` — `CountryState.exhaustion/exhaustHigh/mobilized`; `exhaustionStep` раз в 12 тиков, `exhaustionYearly`; доход умножается в `recomputeIncome` (`incomeMul`), мобилизация — в `mods()` и цене найма. `War.defender` — кто обороняется (для оборонительной войны). Команда `setMobilized`.
- `src/sim/governor.ts` — `buildQueue` (город → {country, items}), `govFocus`, `cityFocus` ({country, focus}); `governorStep` раз в 4 тика (только игроки). Команды `queueBuild`, `unqueueBuild`, `buildAll`, `setFocus`.
- `src/sim/deals.ts` — `payments` (в доход через `applyPayments`), `leases` (ресурсы через `applyLeases` в `recomputeResources`), `pendingDeals`/`nextDealId`; договор `access` проверяется в `canEnter`. Команды `proposeDeal`, `answerDeal`, `dealPreview` (ответ `FromSim.dealPreview`).
- `src/sim/conference.ts` — `conference`, `warScore` («победитель>проигравший»); `conferenceStep` раз в 12 тиков; `offerPeace` запускает конференцию, если у цели ≥ 2 врагов. Пока идёт конференция с игроками, `setPaused(false)` игнорируется. Команда `conferenceAct`.
- `src/sim/fog.ts` — `sim.fog`; `visibility(sim, country)` (кэш на тик), `filterSnapshot`. `SimRunner(post, ms, perPlayer)`: в LAN — свой снимок каждому игроку, в одиночной — фильтр под единственного игрока. Лобби: `ClientMsg.fog`, `lobby.fog`; одиночная — `Game.fogSingle` → `setFog` при выборе страны.
- `src/sim/command.ts` — `landLinks` (фронт только по суше), `CorpsOrder.front.ends` + `segmentOf` (участок), `Corps.arrows` + `arrowsStep`/`setArrow` (команда `corpsArrow`).
- Реки: `tools/mapgen/rivers.ts` (`npm run mapgen:rivers`, после `npm run mapgen` — обязательно повторить) → `MapData.rivers {pairs, lines}`; `sim.riverBetween(a, b)`, `Army.river`, `COMBAT.riverPenalty`. Рисуются в `Game.drawRivers` (Canvas2D поверх карты).
- Режимы карты: `render/mapModes.ts` (цвета, легенды), `Game.setMapMode/repaint` → `MapRenderer.setOwners(…, paint)` заполняет строку цвета таблицы провинций; шейдер красит по альфе цвета, `uCountryBorders` выключает границы стран в «Местности» и «Ресурсах». Shift+1…5.
- UI: `ui/Command.tsx → ArmySidebar` (класс `sb-open` у `#ui` сдвигает панели `.side`), `ui/Deal.tsx`, `ui/Conference.tsx`, усталость — `Exhaustion` в App.tsx, губернатор — `Economy.tsx`.
- Тесты: `test:governor`, `test:deals`, `test:conference`, `test:fog`, `test:frontdraw`, `test:exhaustion` (статистика усталости ИИ); `test:cities` проверяет очередь освоения, колониальную пехоту и интеграцию колоний.

## Плейтест 4 (2026-11-24)
- `Simulation.truces` (ключ «a|b» → тик конца перемирия, в `toSave/fromSave`, в снимке `truces`), `truceWith(a, b)`; ставится в `makePeace`, проверяется в `diplo.warBlock` и в `join` из `onWar`; просроченные чистятся в `diplo.yearly`.
- `Simulation.withdraw(army)` — отход армии в ближайшую свою (иначе союзную/доступную) провинцию; используется в `makePeace` и в конце конференции.
- `Simulation.allyCalls` (не сохраняется) — уже отправленные игрокам события `allyAtWar`; `diplo.notifyAllies` (в `onWar` и раз в год), `diplo.joinBlock/joinWar`. `diplo.coalitionJoiners(target)` — кто из коалиции реально вступает.
- Конференция: `Conference.others` (без вклада — только мир), `CONF.potPerProvince` вместо `CONF.base`, `proceed()` — автопас и ходы ИИ без рекурсии, `canAffordAny()`. Интерфейс: `Game.confCost/conferenceClick/drawConference`, `repaint()` подменяет владельцев взятых провинций (перекраска по подписи `confSig`).
- `command.sideOf(owner)` — «наша сторона» (мы, союзники, вассалы, сюзерен) для `frontLine`, стрелок и расстановки. `Game.mayEnter` повторяет `canEnter` для приказов, `Game.ourSide` — для рисования фронта.
- Команды `cancelTraining`, `cancelBuild`, `joinWar` — в PLAYER_CMDS. У `Notice` есть кнопка-действие (`action`/`actionText`). `Game.cmd` стал публичным.
- `CORPS.aiAdvanceRatio` 0,9, новые `aiStrikeRatio` 1,1, `aiRaidRatio` 1,5 (ИИ в `frontOrder`).

## Ширина боя, снабжение, шаблоны, ассимиляция (2026-11-24)
- `sim/battle.ts`: `combatWidth(terrain, era)`, `sideStats(..., enemyFront)` — доли первой/второй линии и фланг. `Simulation.battleEra(a, b)` вместо `sim.era` для боя и прогноза.
- `sim/supply.ts`: `sideOf`, `depthMap(country)` (обход от своих/союзных незанятых земель, до 12 шагов), `supplyLimit`, `supplyStep` (каждые `SUPPLY.every` тиков, пишет `Army.supply`). Формула и числа — `data/supply.ts` (общие с интерфейсом).
- `sim/templates.ts` + `data/templates.ts`: `Simulation.templates/nextTemplateId/nextDivId` (в сохранении), `Training.div/template`, `Army.div/template`; в `runTraining` отряды с `div` собираются в свою армию (обычные отряды в армию с `div` не вливаются). `reinforceStep` — раз в 12 тиков (тик % 12 === 6). Команды `saveTemplate`, `deleteTemplate`, `recruitDivision`, `setArmyTemplate`. UI — `ui/Templates.tsx` (окно `templates`, `DivisionRecruit`, `ArmyTemplate`).
- `sim/unrest.ts` + `data/unrest.ts`: `Simulation.assim` (провинция → {country, value, from}), `rebelHeld` (в сохранении); `setOwner` вызывает `unrest.onOwnerChange`; `provinceIncome` × `assimMul`; `recruitBlock` — `recruitAssimBlock`. `REBELS = 'rebels'` — особый владелец армий: `atWar` с ним всегда true (и в `Game.atWar`), `checkElimination` его игнорирует, `runSieges` не даёт ему округу и ничейную землю. В интерфейсе мятежники добавлены в `countryNames/Colors/Index`. Снимок: `assim` (провинция → прогресс), `templates`. События `revolt`, `breakaway`, `assimilated`.
- ИИ: `huntRebels` (армии вне корпусов на мятежников), слияние только в пределах лимита снабжения, деление армий > 1,5 × лимит.
- Корпуса в интерфейсе: `OrderMode.kind = 'frontPick'`, `Game.activeCorps()`, `Game.quickArrow(corps, target)` (Ctrl+ПКМ), участок фронта двумя кликами (`drawFront`: первый клик — начало, второй — конец; протяжка тоже работает). `CorpsQuick` в `ui/Command.tsx`.
- Тест: `npm run test:warfare`.

## Интерфейс: масштаб и раскладка (редизайн, 2026-11-25)
- `#ui` масштабируется через CSS `zoom` (`applyScale` в Game.ts), значение — `fitScale(uiScale)`: выбранный масштаб, уменьшенный под окно (минимум `UI_MIN_W × UI_MIN_H` = 1180×700 логических px, не ниже 0,8); пересчёт при `resize`. В `--z` — фактический масштаб.
- **Внутри `#ui` не использовать `vh`/`vw`**: из-за zoom они больше экрана. Вместо них — `var(--vh)` / `var(--vw)` (= 100vh / --z), заданы в style.css на `#ui`.
- `.modal-bg` (z-index 4) имеет отступы 78px сверху и 70px снизу; `.topleft`, `.time`, `.menu` — z-index 5 поверх затемнения. Окна — `max-height: 100%` внутри `.modal-bg`, широкие — flex-колонка с прокруткой `.body`.
- Панель провинции: у своего города класс `.province.tabbed` + `.tabs` + `.tab-body` (листается только содержимое, верх панели закреплён через `top`); вкладка — `ProvTab`, последняя — `lastProvTab` (App.tsx).
- Проверка в браузере: `.claude/launch.json` (конфигурация `dev` → `npm run dev`, порт 5173).
## Плейтест 5 (2026-11-26)
- Конференция: `CONF.potShare` (доля полной цены земель проигравшего) вместо `potPerProvince`; `CONF.capitalExtra`; пороги `capExhaustion/capExhaustionOccupied/capOccupied`, `offer*`, `smallCountry`. `occupation()` не считает занятое мятежниками.
- Бунты: `UNREST.maxPerYear`, `UNREST.calmAt` (в `revoltChance`); в `unrestStep` — множество `restless` (страны с мятежниками на своей земле — без новых бунтов). Новых полей состояния нет, сохранения совместимы.
- UI: `ConferencePanel` справа (`.conf`), при ней `App` не рисует `ArmySidebar/ArmyPanel/FleetPanel/MultiPanel`. Утилита `.ell` (многоточие), `.nowrap`; `.mini` — `white-space: nowrap; flex: none`. `#ui.sb-open > .side` — `top: 104px`; `#ui.sb-open:has(> .side) > .notices` — сдвиг влево.

## Сворачиваемые панели и цвета корпусов (2026-11-27)
- `UIState.collapsed` (ключ панели → свёрнута, localStorage `wow.collapsed`), `Game.toggleCollapsed(key)`. `ui/Collapse.tsx`: `CollapseBtn`, `collapsedClass`, `isCollapsed`, ключи `PanelKey`. CSS: `.p.collapsed > :not(.bar)` скрыт.
- `render/ArmyLayer.ts`: `CORPS_COLORS`, `corpsColor(corps, k)` (по порядку id корпусов владельца; используется и в `ArmySidebar`), `label()` — подпись приказа на карте. Только интерфейс, симуляция не менялась.

## Плейтест 6 (2026-11-27)
- `Toast.province`, `Notice.province`; `Game.eventLocation(e)` → `evLoc` на время `onEvent` (обработка — `handleEvent`), `toast/notice` подхватывают его; `Game.showOnMap(pid)`.
- `ui/Lands.tsx` → `CountryLands` (окно мира, карточка в «Дипломатии»).
- `Simulation.canEnter`: провинция под `REBELS` — только хозяину/друзьям или тем, кто воюет с хозяином; осада у мятежников «чужой» страной возвращает контроль хозяину. `unrestStep` — страховка контроля.
- `conference.finish`: незанятое за очки, но контролируемое участником, → `taken`.
- `SUPPLY.own`, `SUPPLY.ownMaxLoss`; `depthMul(0)` = `SUPPLY.own`.
- `command.ts`: `mustering()` (сбор пополнения в городе), `consolidate()` — якоря от `minStack`, используется и для attack/siege; `mopUp()` (зачистка при «наступать»); `attackOrder` → `front advance`; `runOrder` снимает attack при мире и чистит `stuck`. `CORPS.huntRange` = 400.
- Тест: `npm run test:fixes5`.

## Звук (2026-12-07)
- Только интерфейс: симуляция о звуке не знает. `Game.onEvent` → `eventSfx` → `sound.play`; начало нашего боя и музыка — по снимку (`Game.snapSound`). Приказы звучат в `Game` при отправке команды.
- `sound.attach()` (main.tsx): первый клик/клавиша создаёт AudioContext (требование браузеров), нажатие любой `<button>` — щелчок. В консоли: `sound.play('war')`.
- Цепочка: эффекты → шина sfx (+ свёрточный реверб) → master → компрессор → выход; музыка → шина music → master. Громкость ползунков — в квадрате (ближе к слуху). `MIN_GAP` не даёт одному звуку повторяться чаще N мс.
- **Файлы вместо синтеза:** `public/audio/manifest.json` — `{"sfx": {"war": "sfx/war.ogg"}, "music": [{"file": "music/x.ogg", "eras": [1,2], "mood": "peace"|"war", "title": "…"}]}`. Сэмпл с id эффекта заменяет рецепт. Музыка: трек по эпохе страны игрока и настроению (идёт ли у игрока война), смена настроения — плавный переход, между треками пауза 5–15 с, недавние треки не повторяются.
- Источники звуков — только CC0; музыка — генерируется заранее (Gemini Lyria), ключ — в `.env` (в .gitignore).

## Ветки войск (фундамент юнитов, 2026-12-07)
- `src/data/units.ts` → `BRANCHES: Record<UnitClass, BranchDef>`: `line` (`front` — первая линия, ширина боя; `support` — вторая, `COMBAT.rangedWidth`, половина потерь), `menPerUnit`, `atkMod`/`defMod` (ключи `Mods`), `traits` (`mounted`, `siege`), `icon`, `abbr`, `gens` (поколения). `GENERATIONS[c]` = `BRANCHES[c].gens`.
- Списки для горячего кода: `FRONT`, `SUPPORT`, `MOUNTED`, `NOT_MOUNTED`, `SIEGE_CLASSES`, `PER_UNIT`, `UNIT_ICON`.
- Помощники: `perClass(fn)`, `emptyMen()`, `fillClasses(r, def)` (миграция и частичные составы), `sumMen(men, classes?)`.
- **Новая ветка:** id в `UNIT_CLASSES` (`data/types.ts`) + строка в `BRANCHES` + иконка в `ui/Icons` и `ICON_PATH` (`render/ArmyLayer.ts`) + технологии с `unitGen` + вес для ИИ (`sim/ai.ts`). Сохранения дополняются в `Simulation.fromSave`.
- **Детерминизм:** суммы людей по веткам складываются слева направо в порядке `UNIT_CLASSES` (`sumMen`, `menIn` в battle.ts) — так результаты совпадают с прежним кодом до бита.
- Фаза 3: ветки `pike` (противодействие, `antiMounted`), `archer` (лучники, `mergeInto` → пехота III), `mountain` (горные, `startGen: 0` — открываются технологией). Контры в бою — `counterMul` в `sim/battle.ts` (`COMBAT.antiMounted*`, `mountain*`). Поколения страны = `gensFromTechs(techs)` (`data/tech.ts`, поля `unitGen` и `alsoGen` технологий). Закрытые/устаревшие ветки — `branchBlock`; `foldRetired` переносит устаревшие ветки шаблона в преемника. Тест — `tools/tests/units.ts`.

## Авиация (фаза 5, 2026-12-08)
- `src/data/air.ts`: `AIR_GENS` (поколения: атака, защита, цена, содержание, постройка, `radius`, `needs`), миссии `AirMission` с подписями, константы `AIR`. Поколение страны — `CountryState.airGen` (технологии с полем `airGen`; `airGenFromTechs` для старых сохранений).
- `src/sim/air.ts`: `AirWing` в `sim.airWings`, очередь `sim.airTraining`, `airStep` (постройка, перелёты; раз в `AIR.every` — `checkBases` и `airCalc`: потери, бомбардировка → `sim.bombed`), `updateCover` — каждый тик между `startBattles` и `runBattles` пишет `sim.airCover` («провинция>страна» → доля), её читает `sideBonus` → `SideBonus.air` → `offense × (1 + air)` в `battle.ts`; в прогнозе — строки «Авиация»/«Авиация врага». `sim.bombed` снижает доход в `provinceIncome` и ускоряет осаду. Содержание — в `recomputeIncome`. ИИ — `aiAir`.
- Команды: `buildAir`, `airMission`, `airRebase`, `disbandAir` (runner, `Game`, разрешены в LAN-сервере). Сохранение: `airWings`, `airTraining`, `airIds`, `airCounter`, `airCover`, `bombed`. Снимок: `airWings`, `airTraining`, `bombed`; туман показывает чужие эскадрильи, только если видна их база.
- Интерфейс: `src/ui/Air.tsx` (`Airfield` — во вкладке «Войска» своего города с аэродромом), на карте — плашка «самолёт × число» у аэродрома (жёлтый самолёт — кто-то на задании) и вспышка над бомбимым городом (`ArmyLayer.drawAir`).
- Тест — `tools/tests/air.ts` (`npm run test:air`).

## Типы кораблей (фаза 4, 2026-12-07)
- `src/data/ships.ts` → `SHIP_TYPES: Record<ShipClass, ShipTypeDef>`: `gens` по уровню флота страны (null — тип ещё не существует), `moveMul`, `exposure`, `ai`, `icon`, `hint`. `SHIP_GENS` = поколения линейных (подписи уровня флота). Помощники: `perShip`, `emptyShips`, `sumShips`, `availShipGen(gen, res, cls)`, `shipStats(gen, cls)`, `shipGenDef`.
- `Fleet.ships`/`Fleet.gen` — записи по типам; `ShipTraining.cls`; команда `buildShips` с `cls`.
- `sim/naval.ts`: `capacity` (только транспорты), `fleetShips`, `warships`, `onlySubs`, `mergeFleets`, `blockades(sim, owner, fs)` (правило блокады), бой — `mixOf`/`strength`/`hit` с контрами (`NAVAL.antiSub`, `subVsTransport`, `subHunted`). Туман: `fog.ts` прячет флоты из одних подлодок (`subsSpotted`).
- Тест — `tools/tests/ships.ts`.


## Обкатка ботами (2026-12-08)
- `tools/soak/`: `soak.ts` — одна партия ботов со статистикой и проверками целостности (сохраняет партию при первой проблеме), `batch.mjs` — очередь партий (не больше N одновременно, `nice`), `report.ts` — сводный отчёт, `freeze.sh` — снимок кода для раунда, `inspect.ts`/`detdiff.ts` — разбор сохранений, `duels.ts` — дуэли веток равной цены, `wardiag.ts` — почему ИИ не воюет, `prof.ts` — время тика. Подробно и итоги — `AI/SOAK_REPORT.md`.
- Пример: `sh tools/soak/freeze.sh /tmp/code && node /tmp/code/tools/soak/batch.mjs out/r1 3 264bc:450:1:6 1100:350:1:6 1914:150:1:6`, затем `npx tsx tools/soak/report.ts out/r1 out/r1/report.md`.
- ИИ-десанты — `sim/landingAI.ts` (`aiLanding` раз в 12 тиков из `runAI`, порт сбора передаётся в `aiNaval`, чтобы флот с транспортами ждал армию). Своего состояния в сохранении нет. Тест — `npm run test:ailanding`.
- Пакты ИИ↔ИИ истекают через `AI_PACT_YEARS` (25) лет (`ai.ts`, `yearlyDiplomacy`).
- Доход в `runTraining`/`runConstruction` пересчитывается один раз за тик (флаг `dirty`).
- **Скорость приказов корпусов (2026-12-08):** перед `orderMove` в `strike`/`station`/`mopUp` — `reach()` (заливка суши, проходимой для страны, от места армии; правила как у `findPath` без учёта вражеских армий) отсеивает заведомо недостижимые цели: неудачный поиск пути обходит до 6000 провинций. «Угроза» точек линии в `frontOrder` — через `memo()`. Ход игры не меняется (проверено сравнением состояния через 480 тиков).
