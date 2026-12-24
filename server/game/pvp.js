/**
 * PVP mode: two players race separate boards (player1Board / player2Board)
 * with the SAME mine layout, built once by startPvpGame with a shared opening
 * revealed; there is no per-player generation on first click (ARCHITECTURE.md
 * §5). Updates go to one socket, not the room.
 *
 * Nothing here takes the lock it needs: game/index.js holds that player's
 * action lock across the call. Every function rewrites a whole board field.
 * Lifecycle (start, reset, rematch) lives in controllers/pvpController.js.
 */

const { queuePlayerStatsUpdate } = require('../utils/playerUtils');
const { recordForSockets } = require('../utils/statsRecorder');
const { settleRated } = require('../utils/ratedRace');
const { getAdjacentCells, revealFrom, projectBoard, projectCells, isCleared } = require('../domain/board');
const { pvpIndexOf } = require('../domain/pvpPlayer');
const { io } = require('../utils/initializeClient');
const roomRepo = require('../data/roomRepo');
const { readStamp } = require('../domain/clock');
const playerRepo = require('../data/playerRepo');
const { pvpPlayerFields: playerKeys } = require('../data/keys');
const { SERVER_EVENTS } = require('../../shared/events');

/** `pvpIndexOf` (see domain/pvpPlayer.js for why it never defaults), plus a log. */
const playerIndexOf = (playerData, socketId) => {
    const playerIndex = pvpIndexOf(playerData);
    if (playerIndex === null) {
        console.error(`Player ${socketId} has no pvpPlayerIndex set!`);
    }
    return playerIndex;
};

/** Stops one player's clock. Sent to that socket alone; the opponent's keeps running. */
const stopFor = async (room, socketId, playerIndex) => {
    const startedAt = readStamp(await roomRepo.getField(room, 'startedAt'));
    const endedAt = Date.now();
    await roomRepo.setFields(room, { [playerKeys(playerIndex).endedAtKey]: String(endedAt) });
    io.to(socketId).emit(SERVER_EVENTS.GAME_CLOCK, { startedAt, endedAt });
};

/**
 * Stops both clocks. The loser is still mid-board, so nothing on their side
 * would stop theirs, and it would count on under the game-over dialog.
 */
const stopRace = async (room) => {
    const startedAt = readStamp(await roomRepo.getField(room, 'startedAt'));
    const endedAt = Date.now();
    await roomRepo.setFields(room, { endedAt: String(endedAt) });
    io.to(room).emit(SERVER_EVENTS.GAME_CLOCK, { startedAt, endedAt });
};

/**
 * Reveals from (r, c) on ONE player's board; a mine ends the game for that
 * player only. Returns safe cells revealed, or -1 on a mine.
 */
const reveal = async (board, r, c, room, socketId, toUpdate, playerIndex) => {
    const { hitMine, cellsRevealed } = revealFrom(board, r, c, toUpdate);
    if (!hitMine) return cellsRevealed;

    const { gameOverKey } = playerKeys(playerIndex);
    await roomRepo.setFields(room, { [gameOverKey]: 'true' });

    await stopFor(room, socketId, playerIndex);
    io.to(socketId).emit(SERVER_EVENTS.PVP_GAME_OVER);

    /*
     * NOT revealMines, unlike co-op and the daily: a PVP loss is not terminal.
     * `resetMyBoard` puts this player back on the SAME layout, so revealing
     * here handed them the answer key mid-race. `revealFrom` opens the mine
     * they hit, so that one shows; the rest arrive in `revealToLoser`.
     */
    io.to(socketId).emit(SERVER_EVENTS.PVP_BOARD_UPDATE, {
        board: projectBoard(board),
        playerIndex,
    });

    const opponentSocket = await roomRepo.opponentOf(room, socketId);
    if (opponentSocket) {
        io.to(opponentSocket).emit(SERVER_EVENTS.PVP_OPPONENT_FAILED);
    }
    return -1;
};

/**
 * Tells the opponent how far this player has got. Reads nothing: the roster
 * and `totalSafeCells` come from the snapshot the move took under its lock,
 * and neither changes mid-race.
 */
const broadcastProgressUpdate = (roomState, socketId, newProgress) => {
    const opponentSocket = roomRepo.playersFrom(roomState).find((p) => p !== socketId);

    if (opponentSocket) {
        const totalSafeCells = parseInt(roomState.totalSafeCells || '0', 10);
        io.to(opponentSocket).emit(SERVER_EVENTS.PVP_OPPONENT_PROGRESS, {
            progress: newProgress,
            totalSafeCells,
            percentage: totalSafeCells > 0 ? Math.round((newProgress / totalSafeCells) * 100) : 0
        });
    }
};

/**
 * Whether the race is decided. The winner's flags stop THEM, but the other
 * player's `gameOver`/`gameWon` stay false and they could keep opening cells,
 * with every mine on screen, into a finished game.
 */
const raceIsOver = (roomState) => Boolean(roomState.winnerSocket);

/**
 * Shows the loser their own board. The ONLY place a PVP board is revealed,
 * because it is the only moment a PVP game is over: a detonated player can
 * `resetMyBoard` and race on. Their board, not the winner's, since the two
 * diverged through play (ARCHITECTURE.md §3.1).
 */
const revealToLoser = async (room, winnerSocketId) => {
    const roomState = await roomRepo.getState(room);

    // Through the SLOTS: the slot owns the board being revealed.
    const winnerSlot = roomRepo.pvpSlotOf(roomState, winnerSocketId);
    if (winnerSlot === undefined) return;

    const loserSlot = winnerSlot === 0 ? 1 : 0;
    const loserSocket = roomState[playerKeys(loserSlot).socketKey];
    const board = roomRepo.pvpBoardFrom(roomState, loserSlot);
    if (!loserSocket || !board) return;

    io.to(loserSocket).emit(SERVER_EVENTS.PVP_BOARD_UPDATE, {
        board: projectBoard(board, { revealMines: true }),
        playerIndex: loserSlot,
    });
};

/**
 * Everything `checkWin` reads of the room: this player's outcome, the race's,
 * both slots' sockets (who lost) and the start time. Never a board — the
 * whole hash holds three, and this runs on every open and chord.
 */
const winCheckFields = (playerIndex) => {
    const { gameOverKey, gameWonKey } = playerKeys(playerIndex);
    return [gameOverKey, gameWonKey, 'winnerSocket', 'startedAt', playerKeys(0).socketKey, playerKeys(1).socketKey];
};

/** Won iff every non-mine cell on THIS player's board is open. */
const checkWin = async (board, room, socketId, playerIndex) => {
    const { gameOverKey, gameWonKey } = playerKeys(playerIndex);

    const roomState = await roomRepo.getFields(room, winCheckFields(playerIndex));
    if (roomState[gameOverKey] === 'true' || roomState[gameWonKey] === 'true') {
        return;
    }

    const allNonMinesOpened = board.every((row) =>
        row.every((cell) => cell.isMine || cell.isOpen)
    );

    if (allNonMinesOpened) {
        const winnerSocket = roomState.winnerSocket;

        if (!winnerSocket || winnerSocket === '') {
            // First to finish — the lock decides it when both land at once.
            const lockAcquired = await roomRepo.acquireWinnerLock(room, socketId);

            if (lockAcquired) {
                await roomRepo.setFields(room, {
                    [gameWonKey]: 'true',
                    winnerSocket: socketId
                });
                await stopRace(room);

                const playerName = await playerRepo.getName(socketId);

                io.to(room).emit(SERVER_EVENTS.PVP_PLAYER_WON, {
                    winnerSocket: socketId,
                    winnerName: playerName
                });

                await revealToLoser(room, socketId);

                // A win for this socket and a loss for the other slot. Forfeits
                // record nothing: that game was never played out. Fire-and-forget.
                try {
                    const winnerSlot = roomRepo.pvpSlotOf(roomState, socketId);
                    const loserSocket =
                        winnerSlot === undefined
                            ? null
                            : roomState[playerKeys(winnerSlot === 0 ? 1 : 0).socketKey];
                    const endedAt = Date.now();
                    const startedAt = readStamp(roomState.startedAt);
                    const shared = {
                        mode: 'pvp',
                        board,
                        durationMs: startedAt === null ? null : endedAt - startedAt,
                        players: 2,
                        finishedAt: endedAt,
                    };
                    recordForSockets([socketId], { ...shared, won: true });
                    if (loserSocket) recordForSockets([loserSocket], { ...shared, won: false });
                } catch (error) {
                    console.error('Stats write dropped:', error.message);
                }

                await settleRated(room, roomRepo.pvpSlotOf(roomState, socketId));
                await roomRepo.releaseWinnerLock(room);
            }
        } else {
            // `stopRace` already stopped this clock; stamping again would push
            // the finish out to when they filled in the rest of the board.
            await roomRepo.setFields(room, { [gameWonKey]: 'true' });
        }
    }
};

const openCell = async (row, col, room, socketId, roomState, playerData) => {
    if (roomState.pvpStarted !== 'true') {
        return;
    }

    const playerIndex = playerIndexOf(playerData, socketId);
    if (playerIndex === null) return;
    const { initializedKey, gameOverKey, gameWonKey, progressKey } = playerKeys(playerIndex);

    if (raceIsOver(roomState) || roomState[gameOverKey] === 'true' || roomState[gameWonKey] === 'true') {
        return;
    }

    const numRows = parseInt(roomState.numRows, 10);
    const numCols = parseInt(roomState.numCols, 10);
    if (row < 0 || row >= numRows || col < 0 || col >= numCols) return;

    // Both boards come from startPvpGame; lazy per-player generation is what
    // gave the two players different layouts.
    if (roomState[initializedKey] !== 'true') {
        console.error(`[PVP] board not initialised for player ${playerIndex}`);
        return;
    }
    const board = roomRepo.pvpBoardFrom(roomState, playerIndex);
    if (!board) {
        console.error(`[PVP] Board data missing for player ${playerIndex}`);
        return;
    }

    if (board.length === 0) return;
    if (
        board[row][col] === undefined ||
        !board[row][col] ||
        board[row][col].isOpen ||
        board[row][col].isFlagged
    ) return;

    const toUpdate = [];
    const safeCellsRevealed = await reveal(board, row, col, room, socketId, toUpdate, playerIndex);

    if (safeCellsRevealed === -1) {
        await roomRepo.setPvpBoard(room, playerIndex, board);
        io.to(socketId).emit(SERVER_EVENTS.PVP_UPDATE_CELLS, projectCells(toUpdate));
        return;
    }

    // From the snapshot: progress is this player's alone, written only by
    // moves and resets that hold this same lock, and a mine (the one write
    // `reveal` makes) has already returned above.
    const currentProgress = parseInt(roomState[progressKey] || '0', 10);
    const newProgress = currentProgress + safeCellsRevealed;

    if (safeCellsRevealed > 0) {
        broadcastProgressUpdate(roomState, socketId, newProgress);
        await playerRepo.incrementScore(socketId, safeCellsRevealed);
        await queuePlayerStatsUpdate(room, { immediate: isCleared(board) });
    }

    // The progress lands in the same HSET as the board.
    await roomRepo.setPvpBoard(room, playerIndex, board, { [progressKey]: newProgress.toString() });
    await checkWin(board, room, socketId, playerIndex);
    io.to(socketId).emit(SERVER_EVENTS.PVP_UPDATE_CELLS, projectCells(toUpdate));
};

const chordCell = async (row, col, room, socketId, roomState, knownPlayer) => {
    // game/index.js hands over the player it read to pick the lock.
    const playerData = knownPlayer || await playerRepo.getState(socketId);
    const playerIndex = playerIndexOf(playerData, socketId);
    if (playerIndex === null) return;
    const { gameOverKey, gameWonKey, progressKey } = playerKeys(playerIndex);

    if (roomState.pvpStarted !== 'true') return;
    if (raceIsOver(roomState) || roomState[gameOverKey] === 'true' || roomState[gameWonKey] === 'true') return;

    const board = roomRepo.pvpBoardFrom(roomState, playerIndex);

    if (!board || board.length === 0) return;
    if (row < 0 || row >= board.length || col < 0 || col >= board[0].length) return;
    if (!board[row][col].isOpen) return;

    const adjacentCells = getAdjacentCells(row, col, board);
    const flaggedCells = adjacentCells.filter((adj) => adj.isFlagged).length;
    const toUpdate = [];
    let totalSafeCellsRevealed = 0;

    if (flaggedCells === board[row][col].nearbyMines) {
        for (const adj of adjacentCells) {
            if (!adj.isFlagged && !adj.isOpen) {
                const safeCellsRevealed = await reveal(board, adj.row, adj.col, room, socketId, toUpdate, playerIndex);

                if (safeCellsRevealed === -1) {
                    io.to(socketId).emit(SERVER_EVENTS.PVP_UPDATE_CELLS, projectCells(toUpdate));
                    await roomRepo.setPvpBoard(room, playerIndex, board);
                    return;
                }

                totalSafeCellsRevealed += safeCellsRevealed;
            }
        }
    }

    if (totalSafeCellsRevealed > 0) {
        const currentProgress = parseInt(roomState[progressKey] || '0', 10);
        const newProgress = currentProgress + totalSafeCellsRevealed;
        await roomRepo.setFields(room, { [progressKey]: newProgress.toString() });

        broadcastProgressUpdate(roomState, socketId, newProgress);

        await playerRepo.incrementScore(socketId, totalSafeCellsRevealed);
        await queuePlayerStatsUpdate(room, { immediate: isCleared(board) });
    }

    await checkWin(board, room, socketId, playerIndex);
    io.to(socketId).emit(SERVER_EVENTS.PVP_UPDATE_CELLS, projectCells(toUpdate));
    await roomRepo.setPvpBoard(room, playerIndex, board);
};

const toggleFlag = async (row, col, room, socketId, roomState, knownPlayer) => {
    // game/index.js hands over the player it read to pick the lock.
    const playerData = knownPlayer || await playerRepo.getState(socketId);
    const playerIndex = playerIndexOf(playerData, socketId);
    if (playerIndex === null) return;
    const { gameOverKey, gameWonKey } = playerKeys(playerIndex);

    if (roomState.pvpStarted !== 'true') return;
    if (raceIsOver(roomState) || roomState[gameOverKey] === 'true' || roomState[gameWonKey] === 'true') return;

    const board = roomRepo.pvpBoardFrom(roomState, playerIndex);

    if (!board || board.length === 0) return;
    if (row < 0 || row >= board.length || col < 0 || col >= board[0].length) return;
    if (board[row][col] === undefined || !board[row][col] || board[row][col].isOpen) return;

    board[row][col].isFlagged = !board[row][col].isFlagged;

    const toUpdate = [{
        ...board[row][col],
        row,
        col,
    }];

    // The cell is still CLOSED: projecting keeps the flag from leaking whether it is a mine.
    io.to(socketId).emit(SERVER_EVENTS.PVP_UPDATE_CELLS, projectCells(toUpdate));
    await roomRepo.setPvpBoard(room, playerIndex, board);
};

module.exports = { openCell, chordCell, toggleFlag };
