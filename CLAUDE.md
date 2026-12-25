# CLAUDE.md

Guidance for AI agents working in this repo. Read `ARCHITECTURE.md` for the full system map, socket protocol, and Redis schema.

## What this is

Real-time multiplayer Minesweeper — co-op on one shared board, a 1v1 race, and
a single-player daily challenge. Two deployables in one repo:

- **Frontend** — Next.js 14 App Router at the repo root (`app/`, `components/`, `lib/`). TypeScript, Zustand, Tailwind, and an in-repo design system in `components/ds/`. No UI component library. Vercel.
- **Backend** — `server/`, a **separate npm package** with its own `package.json`, lockfile, and `node_modules`. CommonJS, Express + Socket.io, state in Redis. Heroku.

They share code only through `shared/` (see below). The socket protocol is the
contract: event names live in `shared/events.js`, payload shapes in
`shared/socketPayloads.ts`. The types bind the **client only** — the server is
CommonJS and can't import them, so it validates inbound payloads with
`server/validation.js` and its emits are kept in step by hand.

**`main` is the trunk** — the GitHub default and the only branch anything deploys
from. Heroku auto-deploys the whole repo from `main` and starts it with the root
`/Procfile`; Vercel builds the frontend from the same branch. See
ARCHITECTURE.md §6.

## Commands

```bash
npm run dev:all            # Redis (auto-start) + backend :3001 + frontend :3000
npm run dev                # frontend only
npm run start-server       # backend only
npm test                   # server Jest suite (proxies to `npm --prefix server test`)
npm run test:client        # client unit tests (Vitest) — pure logic + component rendering
npm run test:ui            # browser smoke test; needs dev:all running
npm run verify:deploy      # plays a real game against the DEPLOYED backend
npm run lint
npm run build
```

Backend deps install separately: `npm --prefix server install`.

## Conventions

- 4-space indent (except `app/layout.tsx`, which is 2). No Prettier configured.
- Server is **CommonJS** (`require`/`module.exports`); client is ESM + TypeScript. Do not mix.
- Client imports use the `@/` alias (`@/components/...`, `@/lib/...`, `@/app/store`).
- **Anything that animates reads a `--ms-duration-*` token.** One media query in `app/tokens.css` zeroes them all under `prefers-reduced-motion`, so a hardcoded duration is motion that ignores the user's preference. Motion CSS can't reach — a canvas burst, say — goes through `prefersReducedMotion()` in `lib/motion.ts`.
- **Never write a raw colour, font size or border width in a component.** Every one is a token in `app/tokens.css`, and a theme overrides only the `--ms-palette-*` layer — if something needs a semantic token to change, fix it upstream rather than in the theme. Inside `components/ds/`, read them as CSS custom properties (`var(--ms-intent-primary)`); everywhere else use the Tailwind semantic classes wired to them (`bg-surface-panel`, `text-pixel-sm`). A hex, a `bg-blue-500` or a `text-xs` is a bug — it survives a theme change while everything around it moves.
- **Build UI from `components/ds/`, not from raw elements.** `Button`, `TextButton`, `Input`, `Panel`, `Dialog`, `Badge`, `Table`, `Field`, `RadioCard`, `Switch`. Import from `@/components/ds`, never from a file inside it — except in hot paths like `Cell.tsx`, which imports the one thing it needs directly to avoid pulling the whole barrel.
- Redis values are all strings — booleans are stored as `'true'`/`'false'` and compared as strings, and numbers need `parseInt(..., 10)`.
- **Go through `server/data/roomRepo` / `playerRepo`.** Don't import the Redis client or build a key string outside `server/data`. A mistyped key is a silent no-op, not an error.
- **Read the whole room hash only when you need a board.** `roomRepo.getState` is an HGETALL carrying every board in the room (three in PVP). Reading it per hover and four times per click, while each board was ~17KB of JSON, once put production over its Redis plan's bandwidth and ops limits; boards are encoded now, but it is still the largest read, and every read is an op. Everything else uses `roomRepo.getFields(room, [...])` — a field read but not listed arrives `undefined`, which `server/tests/redisCost.test.js` catches on the paths it plays, along with the per-click and per-hover read counts.
- **A socket handler is a ROW in `server/routes/index.js`, not a `socket.on` call.** The row declares its payload check (`validate`, a pure predicate from `server/validation.js`) and who may send it (`guard`); `routes/register.js` applies rate limit → validate → guard → handler for every route, so that order is structural rather than remembered. Add new payload rules to `validation.js` rather than inline. Pick `GUARDS.ROOM_MEMBER_SILENT` over `ROOM_MEMBER` only for spam surfaces — it refuses without emitting or evicting.
- **Anything that rewrites a board must hold an action lock**, and re-read under it — anything read before the lock is stale by the time the write runs. Co-op shares one board, so its lock is per room (`withActionLock`, taken by `game/index.js` and by `resetGame`). PVP players own separate board fields and are meant to race, so theirs is per player (`withPvpActionLock`, taken by `game/index.js`, `resetMyBoard` and `pvpRematch`) — **never key a PVP lock by room**, that serialises the racers against each other. New state a handler both reads and writes goes inside the lock too, and gets read there rather than passed in. The locks are **not reentrant**: a function holding one must not call anything that takes the same key, and the two PVP keys are only ever taken in index order. The daily challenge follows the same rule per attempt (`dailyRepo.withAttemptLock`), since one browser's token is shared across tabs.
- Board cells are always `{ isMine, isOpen, isFlagged, nearbyMines }`.
- **A stored board is encoded, not JSON** (`server/domain/boardCodec.js`, one byte a cell: a 16x16 board is 265 bytes, not ~17KB). Read and write boards through the repos — `roomRepo.getBoard` / `boardFrom` / `pvpBoardFrom` / `sharedBoardFrom` / `setBoard` / `setPvpBoard` / `dealPvpBoards`, `dailyRepo.boardFrom` / `setAttemptBoard` — and never `JSON.parse` or `JSON.stringify` a board field. Tests seed with `encodeBoard` and read back with `decodeBoard`. The decoder still reads the old JSON, because rooms and daily attempts outlive a deploy. Read trap 13 before rolling the encoding back.
- **Never emit a board or cell list straight from Redis.** Run it through `projectBoard` / `projectCells` (`server/domain/board.js`) so closed cells don't leak `isMine` or `nearbyMines`. Pass `{ revealMines: true }` only for terminal states. See ARCHITECTURE.md §3.1.

## Where things live

| Task | File |
|---|---|
| Add/modify a socket event | `hooks/useGameEvents.ts` (handler table) or `hooks/useGameActions.ts` (emit); server side `server/routes/index.js` (the row) plus the route module beside it |
| Socket route pipeline (rate limit, validate, guard) | `server/routes/register.js`; guards in `server/routes/guards.js` |
| Co-op cell actions | `server/game/coop.js` |
| PVP cell actions | `server/game/pvp.js` |
| Deciding which mode handles an action | `server/game/index.js` — the only dispatch point |
| PVP lifecycle (start/reset/rematch) | `server/controllers/pvpController.js` |
| Quick match (the pairing queue) | `server/controllers/matchmakingController.js`, `server/data/matchRepo.js`; client `components/landing/MatchSearchingDialog.tsx` |
| Practice race (the target time, not a bot) | `lib/practice.ts`, `components/game/PracticeProgress.tsx`; server side is just a co-op room of one |
| Which PVP board a socket owns | `server/domain/pvpPlayer.js` — `pvpIndexOf`; **never** default a missing index to 0 |
| PVP disconnect grace period | `server/utils/pvpForfeit.js` — a reload must not forfeit |
| Solo play from the front page | `components/landing/QuickPlay.tsx` (a PICTURE of a board, never a second `role=grid`; its difficulty pick also sets a new room's board), `lib/soloBoard.ts`; server `server/controllers/soloController.js` — a sudden-death co-op room of one, so a shared link makes it co-op |
| Press-and-hold to flag | `lib/longPress.ts`, wired once on the grid in `components/game/Board.tsx`, not per cell |
| 3BV, clicks and replays | `server/utils/runLog.js` (the IN-MEMORY move log per co-op room, no Redis ops; a restart loses it and that game has no numbers), `server/domain/runMetrics.js` (pure), `server/utils/runRecorder.js` (what a finished run emits and saves), `server/data/replaysRepo.js`; client `state/runSlice.ts`, `components/game/RunStatsPanel.tsx`, `lib/replay.ts` (pure playback), `components/replay/ReplayPlayer.tsx`, `/replay/[id]` |
| Rankings and public profiles | `server/data/clearsRepo.js`, `server/controllers/rankingsController.js`; client `lib/rankingsApi.ts`, `app/rankings/`, `app/player/[id]/`, `components/VisibilityToggle.tsx`. OPT-IN: every public query filters on `users.is_public`, and the wire carries `public_id`, never the account id |
| Ranked 1v1 | `server/domain/rating.js` (pure Elo), `server/utils/ratedRace.js` (which race counts), `server/data/ratingsRepo.js`; only a quick match between two signed-in players, first race only |
| Discord Activity | `lib/discord.ts` (detection, room code, SDK handshake), `components/discord/DiscordLobby.tsx`, the `/server` prefix in `lib/serverUrl.ts` + `lib/initSocket.ts`; server `enter` in `server/routes/room.js`. Setup steps: ARCHITECTURE.md §6 |
| Daily challenge (cell actions, seeded board) | `server/game/daily.js` |
| Daily lifecycle (start/submit/leaderboard) | `server/controllers/dailyController.js` |
| Rejoin-after-reload | `server/controllers/sessionController.js`; `SESSION_RESUME` in `hooks/useGameEvents.ts` |
| Win check, room creation, reset | `server/utils/gameUtils.js` (generation moved to `domain/boardGen.js`) |
| Board generation, no-guess solvability | `server/domain/boardGen.js`, `server/domain/solverUtils.js` (pure — easiest place to add tests) |
| Join/leave, scores, disconnects | `server/utils/playerUtils.js` |
| Redis schema / any data access | `server/data/keys.js` and the repos beside it (`roomRepo`, `playerRepo`, `sessionRepo`, `dailyRepo`) |
| How a board is stored in Redis (the encoding, legacy JSON reads) | `server/domain/boardCodec.js`, called only by `roomRepo` and `dailyRepo`; per-click byte budget in `server/tests/redisCost.test.js` |
| Lock mechanics (in-process queue, lease) | `server/data/locks.js` — one implementation; each repo only picks the key. `withLock` (action, join, matchmaking locks) is an in-memory queue that sends Redis nothing: the plan is metered in ops/sec, and every socket is in one process. Running a second process would need it back in Redis, with a socket.io adapter. Tests see it through `tests/setup/lockAssertions.js` |
| Client state | `state/` (one slice per concern); import from `@/app/store` |
| Design system (buttons, inputs, panels, dialogs, table, icons) | `components/ds/`; barrel at `components/ds/index.ts` |
| Colours, type scale, spacing, border width | `app/tokens.css`, surfaced to Tailwind in `tailwind.config.ts` |
| Component catalog (every primitive on one page) | `app/ds/` — `/ds` route, noindex |
| Token/theme invariants | `app/tokens.test.ts` (parses tokens.css); cross-theme contrast in `scripts/ui-smoke/run.js` |
| Board/controls UI | `components/game/` (Board, StatusBanner, CoopLives, ProgressBar, ScoreTable, FlagCounter, Timer, RoomPanel, GameSummary); `components/Grid.tsx` is layout only |
| Daily challenge UI | `components/DailyChallenge.tsx`, `components/dialogs/DailyDialogs.tsx`, `state/dailySlice.ts` |
| The run clock | `server/domain/clock.js` (server), `lib/gameClock.ts` (the one reading), `components/game/Timer.tsx` |
| Personal best times | `shared/boardKeys.js` (how a record is KEYED — both halves), `hooks/useBestTime.ts` (which store to read), `state/bestsSlice.ts` + `components/BestsSync.tsx` (the account's copy), `lib/bestTimes.ts` (the guest copy, localStorage) |
| Account stats (server-recorded results, streak, profile page) | `server/data/statsRepo.js` (one transaction per result), `server/utils/statsRecorder.js` (socket→user bridge, best-effort), `server/domain/streak.js` (pure UTC day maths), `server/controllers/statsController.js`; client `lib/statsApi.ts`, `app/profile/` |
| Achievements | catalog in `shared/achievements.js` (imported by both halves, declarative so the client can draw progress); moment predicates + evaluator in `server/domain/achievements.js` (pure); awarded inside `statsRepo.recordResult`'s transaction, announced by `utils/statsRecorder` on `achievementsUnlocked`; shelf at `app/profile/AchievementsPanel.tsx`, watermark in `lib/achievementsSeen.ts`, toast in `components/AchievementToast.tsx` (fetched on first unlock by `components/Toasts.tsx`) + `state/achievementsSlice.ts`; one-shot `npm run backfill:achievements` |
| Cell interaction | `components/game/Cell.tsx` |
| Keyboard play, and Space to flag/chord under the mouse | `hooks/useKeyboardControls.ts` — Space belongs to whichever of the keyboard cursor and the mouse MOVED last (Tab and the movement keys hand it back), and the mouse's cell is hit-tested at the keypress rather than remembered from `mouseenter`. While the mouse holds it, a press that misses every cell (the gaps are ~1/8 of the board) is SWALLOWED, never handed to the page to scroll; setting `spaceToFlag` |
| Room create/join UI | `components/landing/` (one file per form or dialog); `components/Landing.tsx` composes them. Everything fits the first screen, so a new option goes in `RoomOptionsDialog.tsx`, not on the page (`scripts/ui-smoke/solo.js` measures it) |
| Board sizes, difficulty densities, limits, validity rule | `shared/boardConfig.js` — imported by both halves |
| Socket event names | `shared/events.js` — imported by both halves |
| Socket payload types | `shared/socketPayloads.ts` — keyed by the event VALUE (`'gameClock'`), not its constant name |
| Post-deploy check | `scripts/verify-deploy/` — `npm run verify:deploy` |
| Tip jar ("Buy me a coffee") | `SUPPORT_URL` in `lib/site.ts`; the one link is `components/SupportLink.tsx`, shown in the /settings About section and in `GameSummary` when its dialog passes `won` |
| Client test setup (jsdom, DOM cleanup) | `vitest.config.ts`, `test/setup.ts` |
| Motion / reduced motion | `--ms-duration-*` in `app/tokens.css`; `lib/motion.ts` for the JS path |
| Add a friend from a game | `server/controllers/roomFriendController.js` — the client names a co-player by SOCKET id and the server resolves the account, after checking BOTH sockets are in the room; account ids NEVER go on the wire. Guests, blocks and departed sockets are filtered server-side. Client `components/game/AddFriendsFromGame.tsx`, inside `GameSummary` |
| Friend presence + invites | `server/utils/presence.js` — presence is DERIVED from the live socket map, never stored, and the scan must never become a `user:<id>` room (room codes share that namespace); `server/controllers/friendInviteController.js` (friendship, sender-in-room, capacity, per-pair cooldown, all refusals silent); client `state/friendsSlice.ts`, `components/FriendInviteToast.tsx` (fetched on first invite by `components/Toasts.tsx`), `components/game/InviteFriendDialog.tsx` (mounted ONCE by Grid — RoomPanel renders in both layout clusters) |
| Friends (mutual graph, codes, blocks) | `server/domain/friendCode.js` (PURE — alphabet, generation AND the validation rule, which cannot live in `validation.js`: that sits below `domain/` in the layer order); `server/data/friendsRepo.js` (caps, reciprocal-accept, block semantics); `server/controllers/friendsController.js` for the REST half, `server/routes/friends.js` for the three ROOM-scoped socket routes; client `lib/friendsApi.ts` + `app/profile/FriendsPanel.tsx`. A block placed ON you answers exactly like an unknown code — never name it. Plan: `SOCIAL_PRD.md` |
| Board pings ("look here") | `pingCell`/`playerPing`; handler in `server/routes/social.js` beside hover and emote, suppressed in PVP like hover, and sharing the emote's expression bucket from its row in `server/routes/index.js`; click interception is ONE capture listener on the grid in `components/game/Board.tsx` reading each cell's `data-row`/`data-col`, never per-branch inside `Cell.tsx`; ring in `components/game/PingLayer.tsx`; arming in `state/inputSlice.ts`; `P` in `hooks/useKeyboardControls.ts` |
| Reactions (emotes) | catalog in `shared/emotes.js` (ids + labels, imported by both halves); art in `components/ds/emoteArt.ts` (PURE, token-painted) drawn by `Emote.tsx`; tray + feed in `components/game/EmoteBar.tsx`; feed state in `state/roomSlice.ts`; lifetime and wording in `lib/emotes.ts`; server handler in `server/routes/social.js` behind `isValidEmoteId` and the shared expression bucket in `server/domain/rateLimit.js`. Plan: `SOCIAL_PRD.md` |
| Sound effects | `lib/sound.ts` — synthesised Web Audio blips, NO asset files; gates on `settings.sound` + background tabs; unlock installed by `SettingsSync` |
| Palette / theming | `lib/theme.ts` (list, applyTheme, cursor ramp); cards in `components/ThemeCards.tsx`, mounted by the /settings Appearance section |
| Seasonal (holiday) palettes — windows, precedence, the override | `lib/holidays.ts`; the `data-theme` blocks live with every other palette in `app/tokens.css` |
| Mine/flag sprites | art in `components/ds/spriteArt.ts` (PURE — importable by `lib/`), drawn by `sprites.tsx` (the `<symbol>` defs and the `<Sprite>` that points at them); grids are 16x16 character rows like `icons.tsx` (shared renderer in `pixelArt.ts`). GENERAL sets are pinnable via `settings.spriteSet` (picker: `components/SpriteSetCards.tsx`, wiring: `components/SpriteDefsHost.tsx`); SEASONAL pairs are never pinnable and win over the pin while their window paints. Every set is on `/ds` |
| Custom themes (9-colour core → derived palette, editor, sync) | `lib/customThemes.ts` (derivation + validation), `components/ThemeStudio.tsx` (editor), `lib/themesApi.ts`; server `server/data/themesRepo.js`, `server/controllers/themesController.js` |
| Settings (schema, storage, no-flash script) | `lib/settings.ts`; slice in `state/settingsSlice.ts`; page at `app/settings/`; sync in `components/SettingsSync.tsx` + `lib/settingsApi.ts`; server side `server/data/settingsRepo.js`, `server/controllers/settingsController.js` |
| Dialogs | `lib/dialogs.ts` for ids and `openDialog`/`closeDialog`; `components/ds/Dialog.tsx` for the shell; markup in `components/dialogs/` (`GameDialogs`, `DailyDialogs`), `Grid.tsx`, `Landing.tsx`, `Footer.tsx` |

## Traps

Read `ARCHITECTURE.md` §8-9 before changing server code. The ones most likely to bite:

1. **The server's layers are enforced, not suggested.** `tests/layering.test.js` derives the import graph from source and fails on a cycle, on any module importing a higher layer, or on anything in `domain/` reaching outside it. Order, lowest first: `config`/`validation` → the io and Redis singletons → `domain/` (pure) → `data/` → `utils/` → `game/` → `controllers/` → `routes/` → `server.js`. This exists because `gameUtils` and `playerUtils` used to require each other, which made `resetGame()` throw *depending on which file node loaded first*; `tests/resetGame.test.js` still guards that one function and its require order is load-bearing. **`shared/` is the one exception, at every layer including `domain/`** — it holds no I/O and belongs to both deployables, so `importsOf` filters it out of the graph entirely. That means the test cannot catch anything about it: a `shared/` module that grew a Redis call would sail straight through. Keep `shared/` pure.
2. **Adding a socket event touches four places**: `shared/events.js` (the name), `shared/socketPayloads.ts` (the payload), the server side (a row in `server/routes/index.js` for inbound, the emit for outbound), and the client table in `hooks/useGameEvents.ts`. `server/tests/events.test.js` fails if they drift. It was five until `shared/events.js` started freezing its objects — `Object.freeze` makes TypeScript infer `'boardUpdate'` instead of widening to `string`, which is what a hand-written `events.d.ts` used to buy. **Don't unfreeze them**: nothing breaks loudly, the handler table just degrades to `any`.
3. **`components/Grid.tsx` mounts the board exactly ONCE.** Two *control* clusters remain (desktop `hidden xl:flex`, mobile `xl:hidden`) because those arrangements genuinely differ, but they sit on one flex line with the single board between them. Don't move `<Board>` inside a cluster to "fix" a layout — that puts 512 cells in the DOM for a 16x16 game and makes every DOM query ambiguous. `scripts/ui-smoke/run.js` asserts the count and will fail. Where the layouts genuinely differ it is an explicit prop (`variant`), not a second copy.
4. **Socket handlers go in the `hooks/useGameEvents.ts` table**, not in a component. Registration and cleanup are derived from that table; don't call `socket.on` directly.
5. **Dialogs are native `<dialog>` elements**, opened imperatively via `openDialog(DIALOGS.x)` and closed by submitting their `form method="dialog"`, so don't convert them to conditional rendering casually. Never type a dialog id as a string literal — import it from `lib/dialogs.ts`. **Use `<DialogClose>` for any button meant to dismiss a dialog**: `<Button>` defaults to `type="button"`, and a close button that isn't `type="submit"` silently stops closing with nothing wrong in the markup.
6. **`components/ds/` primitives are shared — check every call site before changing one.** They replaced Chakra and NES.css, both now removed, so there is no upstream to fall back on. Three border treatments exist deliberately: controls are *notched* (cut corners, offset `box-shadow`, `pixel.module.css`), regions are *boxed* (square border), and board cells are *bevelled* (two inset shadows, `board.module.css`) — a board can hold 512 cells, so it takes the cheap treatment. Don't reach for `border-image` — that is what made NES.css's inputs render dashed in Chrome.
7. **PVP players race the SAME board**, generated once by `startPvpGame` with a shared opening already revealed. Don't reintroduce per-player generation on first click — that is what used to make the layouts differ.
8. **The root `/Procfile` and `heroku-postbuild` are load-bearing** — Heroku deploys the whole repo and starts it with them, and it is now the only Procfile (a second, inert one under `server/` was removed). Don't "tidy" the root ones, and see ARCHITECTURE.md §6 before touching the duplicated server deps in the root `package.json`.
9. **The daily challenge is NOT a room, on purpose.** A room is a shared mutable board with a membership list and a broadcast channel; the daily is one immutable template copied per player, with nothing to broadcast. It has its own keys, repo and events, addressed by **UTC date + an opaque browser token** rather than room code + socket id — which is also what lets an attempt survive a reconnect. Don't route it through `roomRepo`, `game/index.js` or the room `isValid` guard; see ARCHITECTURE.md §5.
10. **Board records are keyed by dimensions, mine count and HOW MANY CLEARED IT — never by the size/difficulty labels.** `setDimensions` gives a joining player the room's numbers and leaves `boardSize`/`difficulty` at whatever they last picked, so anything keyed on a label files a joiner's data under a board they never played; `labelForKey` derives the display name back from the numbers. The group count is part of the identity because two people split a board and finish faster than one person can by construction — with one slot per board the group time takes it and no solo run is ever a record again, which is the bug the server's rows had until the `group-board-best-keys` migration. **The rule lives in `shared/boardKeys.js` and both halves import it**: the client to look a record up, the server to write one, and a PVP race counts as ONE player on both sides (`playersForClear`) because you clear the whole board yourself. Server-side the key is built in exactly one place — `utils/statsRecorder`, from the board and the room a game-over site already reports — and `statsRepo` reads the count back out of the key (`playersFromKey`) rather than deriving it again; a second derivation beside the key is how a row ends up keyed one way and captioned another. Signed in, the ACCOUNT's records are what the game shows (`hooks/useBestTime.ts`); localStorage is the guest copy, the fallback when they cannot be fetched, and folded into the account once on first sign-in (`BestsSync`, watermark in `lib/bestTimes.ts`). The daily files no board record at all — a different board every day would otherwise become the record for a board nobody can replay.
11. **A seasonal palette is PAINT, never DATA.** A holiday overrides `settings.theme` for the length of its window and must not write to it — someone who set Game Boy in March expects it back in November. That is why the override is resolved rather than folded into the blob (`applySideEffects` in `state/settingsSlice.ts`, and again inside `NO_FLASH_SCRIPT`), and why picking the already-lit holiday card is a deliberate no-op. Switching to anything else records `seasonalDismissed` for that occurrence only. Seasonal ids stay in `VALID_THEME_IDS` and on `/ds` all year — dropping them out of season would invalidate a stored value and hide the palette from the contrast audit. **The resolved value lives in the store as `seasonalOverride`, not in a component**: it moves on the CLOCK with nothing else changing, so anything deriving it from `new Date()` during render goes stale at midnight with no state change to re-render it. `refreshSeasonal` advances it — armed one timer at a time from `msUntilLocalMidnight`, since whole-day windows can only turn over at local midnight. **The mine and flag sprites follow the same rule.** They are pixel art (`components/ds/sprites.tsx`), mounted ONCE as two `<symbol>`s by `<SpriteDefs>` in the layout; every cell holds a two-node `<use>` pointing at them. That indirection is what keeps a holiday from costing a render: the defs follow the `data-theme` attribute — through a MutationObserver, **not** the store, because the no-flash script, the settings slice and `/ds` all set it and only the attribute knows all three — and `<use>` is a live reference, so every flag on the board redraws without React touching a cell. Inlining the art per cell instead would put ~40 rects in each of up to 99 mine cells. The default pair and every GENERAL set are drawn in TOKENS rather than literals, because they paint on twelve palettes: a black bomb vanishes on Game Boy, whose mine cell is its darkest green; only the seasonal pairs may use literal hex, each appearing on its own palette alone. The picker offers GENERAL sets only (`settings.spriteSet`), and the pin obeys the same paint-over-data rule as the theme: while a holiday window is open its pair wins over the pin, and the pin comes back when the window closes. Seasonal ids are not valid pins — `sanitizeSettings` drops them.
12. **Mine density has a measured ceiling.** Difficulty is a density in `shared/boardConfig.js`, and `Extreme` sits at 20.6% because that is the highest the no-guess generator can actually deliver — above it the retry loop exhausts and falls back to a guessy board *silently*. Don't raise a density, or lower `DEFAULT_MAX_ATTEMPTS`, without re-measuring the solvable rate; see ARCHITECTURE.md §5. Board dimensions come from the size axis, mines are always derived — never add a hand-typed mine count back.
13. **Never roll back past the board encoding (#172) with a plain revert.** The code before it `JSON.parse`s every board field, so `main` auto-deploying the revert breaks every co-op and PVP room written since. Moves and join snapshots throw, co-op rooms recover only through a reset, and PVP rooms stay stuck. The daily goes down until UTC midnight, because today's template is stored encoded and is not regenerated while it exists. To undo the encoding, ship a build that still decodes both formats but writes JSON, and let boards convert on their next move. Never drop the JSON branch of `decodeBoard` on a timetable either: a join refreshes a room's expiry, and a finished board is not rewritten until a reset or rematch, so a JSON board can outlive the 24 hours a room is meant to live.
14. **Whatever the root layout reaches statically ships on every route**, and Next's "First Load JS" column under-counts it: measure from the script tags in the prerendered `.next/server/app/<route>.html` instead. `app/bundleBoundaries.test.ts` pins the rules, since breaking one only makes pages heavier. REST clients take the backend URL from `lib/serverUrl.ts`, never `lib/initSocket.ts` (that import put socket.io, ~12 kB gz, on every page). Inter is declared only in `components/marketing/proseFont.ts` (in the layout, next/font preloaded 48 kB on the game page, which never sets it). Rarely-shown layout UI loads through `components/Toasts.tsx`, and `canvas-confetti` is `import()`ed on the first burst. Two things that look like wins and are not, both measured: **don't lazy-load `Grid`** with `next/dynamic` — it saves ~8 kB on the landing page, but a lazy component suspends at least once and React 18 throttles the reveal of a Suspense fallback by ~500ms, so joining a room went from ~50ms to ~790ms even with the chunk prefetched. And **don't route the layout around the `components/ds` barrel**: the layout chunk is what shares the design system with every page that uses it, and direct imports there made five routes heavier to lighten two.

## CI

`.github/workflows/ci.yml` runs on every PR and on `main` after merge, in two
jobs:

- **`checks`** — lint, `tsc --noEmit`, the client unit tests, the server tests, a production build.
- **`ui-smoke`** — `npm run test:ui` against a real stack: a `redis:7` service
  container, the backend and the Next dev server, driven through headless
  Chrome. Roughly two minutes.

`main` auto-deploys to Vercel and Heroku, so a red `main` means production is
about to be broken — treat it as an incident, not a chore.

They are separate jobs deliberately. `ui-smoke` is the flakiest thing in the
pipeline, and when it fails the lint and test results should still be readable
rather than buried under a browser timeout. Running it locally is still faster
than waiting for CI, but it is no longer the only thing standing between a
client regression and `main`.

`npm run verify:deploy` is NOT in CI: it plays a real game against production.
Run it after a release, by hand.

## Scoring

One point per safe cell a move opens, cascades included — the same rule for
clicks and chords, co-op and PVP. Both modes are compared directly in
`server/tests/scoringParity.test.js`; change one and that suite fails.

## Testing

Jest, in `server/tests/`, run from the repo root with `npm test`. Covers board
generation and the solver, board primitives and projection, the board storage
encoding (and that boards stored as JSON before it still play), payload
validation, mode dispatch, the Redis key schema and repositories, concurrent
co-op moves, and the `resetGame` require-order regression.

`io` and Redis are mocked globally by `server/tests/setup/mockInfra.js`, so no
test reaches real infrastructure; declare a per-file `jest.mock` when you need to
assert on them (`gameUtils.test.js` shows the pattern).

That mock hands back canned values with **no store behind them**, and settles in
call order, so it cannot show one write landing on top of another. Anything about
overlapping handlers uses `server/tests/setup/fakeRedis.js` instead — a real
in-memory store whose every command yields to the event loop, so two moves
interleave the way they do against a real server. `coopConcurrency.test.js` shows
the pattern: seed the room, fire two actions with `Promise.all`, assert on what
Redis ended up holding.

For the client, `npm run test:ui` drives the real app in headless Chrome against
a local backend (`scripts/ui-smoke/`). It needs `npm run dev:all` running first,
and uses the Chrome already on the machine — no extra dependencies. It covers
room creation, the first-click cascade, flagging, the flag counter, reset,
leaving, and a two-client PVP round. **Run it after touching `app/`,
`components/` or `hooks/`** — CI runs it too, but locally it is the faster loop.

`CI=1` adds `--no-sandbox` and `--disable-dev-shm-usage`, which the runner needs
and a laptop does not. Set it if you ever reproduce a CI-only browser failure.

It does not cover chording: making a chord do something visible requires knowing
where the mines are, and the client deliberately cannot see that (boards are
projected server-side). Chording is covered server-side instead, in
`server/tests/chord.test.js`.

`npm run test:client` is Vitest over the frontend directories. It holds two
kinds of test, told apart **per file** rather than by directory:

- **Pure logic** runs in Node and needs nothing. It exists because some client
  code is load-bearing and invisible when wrong: the WCAG maths behind the `/ds`
  contrast audit would otherwise report plausible, wrong numbers forever.
- **Component rendering** opts into a DOM with `// @vitest-environment jsdom` on
  the first line of the file. The fast majority never pays for one, and every
  file states what it needs.

Write component tests for what fails *silently* — the accessible name that
quietly stops resolving, the dialog button that stops closing, the copy that
stops appearing. `getByRole(role, { name })` is the workhorse: it fails both
when the role goes and when the name stops resolving, which is how most of these
break. Asserting a class name or a snapshot instead just pins the markup in
place and catches nothing.

jsdom has **no layout engine**, so it can tell you a control is unreachable by
name but never that it is off-screen, overlapping or the wrong size. It also
implements `<dialog>` without the bit where submitting a `method="dialog"` form
closes it. Anything in that territory belongs in the smoke suite instead.

**Appearance is covered in two places, and neither is a screenshot.**
`app/tokens.test.ts` parses `app/tokens.css` for what CSS fails silently on — a
`var()` pointing at a name that does not exist, a theme overriding a token that
was renamed, a theme reaching past the palette layer, a semantic token holding a
literal colour. The smoke suite then walks every palette on `/ds` and checks the
WCAG audit in a real browser, because contrast depends on what was painted.

That second one is a **ratchet**, not a pass/fail: `gameboy` and `c64` cannot
meet AA everywhere and still be four shades of green and sixteen C64 colours.
The known failures are listed in `KNOWN_CONTRAST_FAILURES`, a new one fails the
suite, and fixing one prints a note telling you to delete the entry. Deliberately
NOT screenshot diffing — dev is macOS, CI is Linux, and the font rasterises
differently, so pixel baselines would be permanently red for reasons unrelated
to the design system.

`npm run verify:deploy` (`scripts/verify-deploy/`) is the only check that touches
the deployed stack. It connects real sockets to production — override with
`VERIFY_SERVER` — and plays enough of a game to prove the shared PVP board, the
scoring rule and the projection guarantee survived the deploy. Run it after a
release; it needs no local stack.

Note what it does NOT prove on its own: comparing the two `pvpBoardUpdate`
payloads passes even when the boards stored per player differ, because
`startPvpGame` emits the board it just built rather than what it wrote. That is
why the check plays a cell on both sides and compares the answers — only that
reads the stored boards back.
