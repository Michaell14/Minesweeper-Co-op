/**
 * Co-op mode: every player in the room shares one board, and cell actions are
 * broadcast to the room. Every function reads the board, mutates it and writes
 * all of it back, so game/index.js holds the room's action lock across the
 * call and reads the snapshot it passes in under that lock; do not call in
 * without it.
 */

const { generateBoard } = require('../domain/boardGen');
const { checkWin, CHECK_WIN_FIELDS } = require('../utils/gameUtils');
const { queuePlayerStatsUpdate } = require('../utils/playerUtils');
const { getAdjacentCells, revealFrom, projectBoard, projectCells, isCleared } = require('../domain/board');
const { clockOf, readStamp } = require('../domain/clock');
const { io } = require('../utils/initializeClient');
const roomRepo = require('../data/roomRepo');
const playerRepo = require('../data/playerRepo');
const { recordForSockets } = require('../utils/statsRecorder');
const runLog = require('../utils/runLog');
const { finishRun } = require('../utils/runRecorder');
const { SERVER_EVENTS } = require('../../shared/events');

/**
 * What a move re-reads after writing its board: the win check's fields, plus
 * `endedAt` for the clock. Never the board — the move holds the one it wrote.
 */
const AFTER_MOVE_FIELDS = [...CHECK_WIN_FIELDS, 'endedAt'];

/** The room as the move left it, minus the board it already has. */
const readAfterMove = (room) => roomRepo.getFields(room, AFTER_MOVE_FIELDS);

/**
 * Returns safe cells opened, -1 for a fatal mine, or -2 for a nonfatal mine.
 * Relaxed rooms spend one shared life; either mine result stops a chord.
 * `move` is the click behind it, logged here when it is the one that ends the run.
 */
const reveal = async (board, r, c, room, socketId, toUpdate, roomState, move) => {
    const { hitMine, cellsRevealed } = revealFrom(board, r, c, toUpdate);
    if (!hitMine) return cellsRevealed;

    if (roomState.relaxed === 'true') {
        const livesRemaining = Math.max(0, Number(roomState.livesRemaining ?? 3) - 1);
        await roomRepo.setBoard(room, board, { livesRemaining: String(livesRemaining) });
        io.to(room).emit(SERVER_EVENTS.COOP_LIVES, { room, relaxed: true, livesRemaining });
        if (livesRemaining > 0) return -2;
    }

    const gameOverName = await playerRepo.getName(socketId);
    const endedAt = Date.now();
    // The clock goes first: the loss opens the summary, which reads the final time.
    const startedAt = readStamp(await roomRepo.getField(room, 'startedAt'));
    io.to(room).emit(SERVER_EVENTS.GAME_CLOCK, { startedAt, endedAt });
    io.to(room).emit(SERVER_EVENTS.GAME_OVER, gameOverName);
    await roomRepo.setFields(room, {
        gameOver: 'true',
        gameOverName: gameOverName || 'Unknown',
        endedAt: endedAt.toString()
    });

    // Clients have no mine positions up front; without this only the detonated mine shows.
    io.to(room).emit(SERVER_EVENTS.BOARD_UPDATE, projectBoard(board, { revealMines: true }));

    // The loss, for every signed-in player's stats. Fire-and-forget.
    try {
        const players = JSON.parse((await roomRepo.getField(room, 'players')) || '[]');
        recordForSockets(players, {
            mode: 'co-op',
            relaxed: roomState.relaxed === 'true',
            board,
            won: false,
            durationMs: Number.isFinite(startedAt) ? endedAt - startedAt : null,
            players: players.length,
            finishedAt: endedAt,
        });
    } catch (error) {
        console.error('Stats write dropped:', error.message);
    }
    // At the end itself: a replay stops there and would skip a later move.
    runLog.record(room, { ...move, actor: socketId, opened: toUpdate, at: endedAt });
    finishRun(room, { board, won: false, endedAt });
    return -1;
};

const openCell = async (row, col, room, socketId, roomState) => {
    if (roomState.gameOver === 'true' || roomState.gameWon === 'true') {
        return;
    }

    let board = roomRepo.boardFrom(roomState);

    if (!board || board.length === 0) return;
    if (row < 0 || row >= board.length || col < 0 || col >= board[0].length) return;
    if (
        board[row][col] === undefined ||
        !board[row][col] ||
        board[row][col].isOpen ||
        board[row][col].isFlagged
    ) return;

    const numRows = parseInt(roomState.numRows, 10);
    const numCols = parseInt(roomState.numCols, 10);
    const numMines = parseInt(roomState.numMines, 10);
    let justInitialized = false;

    // First reveal generates the board. The init lock predates the room action
    // lock this call already runs under and is kept as a second line of defence.
    if (roomState.initialized === 'false') {
        const lockAcquired = await roomRepo.acquireInitLock(room, socketId);

        if (lockAcquired) {
            const freshState = await roomRepo.getField(room, 'initialized');
            if (freshState === 'true') {
                // Someone else generated it while we waited for the lock.
                await roomRepo.releaseInitLock(room);
                board = await roomRepo.getBoard(room);
            } else {
                const shouldNoGuess = roomState.noGuess !== 'false';
                board = generateBoard(numRows, numCols, numMines, row, col, { noGuess: shouldNoGuess });
                // The clock starts on the first reveal: a room can sit open for minutes first.
                const startedAt = Date.now();
                await roomRepo.setBoard(room, board, {
                    initialized: 'true',
                    startedAt: startedAt.toString()
                });
                runLog.begin(room, {
                    board,
                    startedAt,
                    players: roomRepo.playersFrom(roomState),
                    soloRules: roomState.relaxed !== 'true' && shouldNoGuess,
                });
                await roomRepo.releaseInitLock(room);
                justInitialized = true;
            }
        } else {
            // Someone else holds it: poll briefly for their board.
            let generated = false;
            for (let i = 0; i < 5; i++) {
                await new Promise(resolve => setTimeout(resolve, 100));
                const currentState = await roomRepo.getField(room, 'initialized');
                if (currentState === 'true') {
                    board = await roomRepo.getBoard(room);
                    generated = true;
                    break;
                }
            }

            /*
             * Give up on the CLICK, not the board: `board` is still the empty
             * grid, and revealing from it would cascade the whole thing open
             * over the layout the lock holder is generating.
             */
            if (!generated) {
                console.error(`[coop] board for ${room} was never initialised; dropping the move`);
                return;
            }
        }
    }

    const toUpdate = [];
    const move = { kind: 'open', row, col };
    const safeCellsRevealed = await reveal(board, row, col, room, socketId, toUpdate, roomState, move);
    if (safeCellsRevealed !== -1) runLog.record(room, { ...move, actor: socketId, opened: toUpdate });

    // One point per safe cell opened, cascades included, the same rule PVP
    // uses (server/tests/scoringParity.test.js). A detonation (-1) scores nothing.
    if (safeCellsRevealed > 0) {
        await playerRepo.incrementScore(socketId, safeCellsRevealed);
        // A clearing move wins in checkWin below: its scoreboard goes first.
        await queuePlayerStatsUpdate(room, { immediate: isCleared(board) });
    }

    await roomRepo.setBoard(room, board);

    // Re-read: `reveal` may have just ended the game.
    const freshRoomState = await readAfterMove(room);

    // The start goes out before the win check. A first click that clears the
    // whole board wins inside checkWin, and a running clock sent after its
    // stopped one would restart the timer.
    if (justInitialized) {
        io.to(room).emit(SERVER_EVENTS.GAME_CLOCK, clockOf(freshRoomState));
    }

    // `freshRoomState` predates any win checkWin records, hence its result.
    const wonNow = await checkWin(freshRoomState, board, room);
    const isOver = wonNow || freshRoomState.gameOver === 'true' || freshRoomState.gameWon === 'true';

    if (justInitialized) {
        // A win already sent the revealed board; a hidden one now would cover it.
        if (!wonNow) {
            io.to(room).emit(SERVER_EVENTS.BOARD_UPDATE, projectBoard(board, { revealMines: isOver }));
        }
    } else {
        io.to(room).emit(SERVER_EVENTS.UPDATE_CELLS, projectCells(toUpdate, { revealMines: isOver }));
    }
};

const chordCell = async (row, col, room, socketId, roomState) => {
    if (roomState === undefined || !roomState || roomState.gameOver === 'true' || roomState.gameWon === 'true') {
        return;
    }

    const board = roomRepo.boardFrom(roomState);

    if (!board || board.length === 0) return;
    if (row < 0 || row >= board.length || col < 0 || col >= board[0].length) return;
    if (!board[row][col].isOpen || board[row][col].isMine) return;

    const adjacentCells = getAdjacentCells(row, col, board);
    const flaggedCells = adjacentCells.filter((adj) => adj.isFlagged || (adj.isOpen && adj.isMine)).length;

    let scoreIncrement = 0;
    const toUpdate = [];
    const move = { kind: 'chord', row, col };

    if (flaggedCells === board[row][col].nearbyMines) {
        for (const adj of adjacentCells) {
            if (!adj.isFlagged && !adj.isOpen) {
                const safeCellsRevealed = await reveal(board, adj.row, adj.col, room, socketId, toUpdate, roomState, move);

                // A chord can uncover more than one mine; `reveal` has already
                // ended the game and sent the whole board, so carrying on would
                // announce a second gameOver and score cells opened after the loss.
                if (safeCellsRevealed === -1) {
                    await roomRepo.setBoard(room, board);
                    return;
                }

                if (safeCellsRevealed === -2) break;
                scoreIncrement += safeCellsRevealed;
            }
        }
    }

    runLog.record(room, { ...move, actor: socketId, opened: toUpdate });

    // Nothing scored, nothing for the scoreboard to show: no reads, no emit.
    if (scoreIncrement > 0) {
        await playerRepo.incrementScore(socketId, scoreIncrement);
        await queuePlayerStatsUpdate(room, { immediate: isCleared(board) });
    }
    await roomRepo.setBoard(room, board);
    // Re-read: revealing may have just ended the game; the stale snapshot would
    // let a chord that detonates also report a win.
    await checkWin(await readAfterMove(room), board, room);
    io.to(room).emit(SERVER_EVENTS.UPDATE_CELLS, projectCells(toUpdate));
};

const toggleFlag = async (row, col, room, socketId, roomState) => {
    if (!roomState || roomState.gameOver === 'true' || roomState.gameWon === 'true') return;

    const board = roomRepo.boardFrom(roomState);

    if (!board || board.length === 0) return;
    if (row < 0 || row >= board.length || col < 0 || col >= board[0].length) return;
    if (board[row][col] === undefined || !board[row][col] || board[row][col].isOpen) return;

    board[row][col].isFlagged = !board[row][col].isFlagged;
    runLog.record(room, { kind: 'flag', actor: socketId, row, col });

    const toUpdate = [{
        ...board[row][col],
        row,
        col,
    }];

    // The flagged cell is still CLOSED; projecting stops the toggle leaking its mine status.
    io.to(room).emit(SERVER_EVENTS.UPDATE_CELLS, projectCells(toUpdate));
    await roomRepo.setBoard(room, board);
    await checkWin(await readAfterMove(room), board, room);
};

module.exports = { openCell, chordCell, toggleFlag };
