const { io } = require('./initializeClient');
const { createEmptyBoard, projectBoard } = require('../domain/board');
const { pvpPlayerFields } = require('../data/keys');
const { scheduleForfeit } = require('./pvpForfeit');
const roomRepo = require('../data/roomRepo');
const { replayClockOf } = require('../domain/clock');
const playerRepo = require('../data/playerRepo');
const sessionRepo = require('../data/sessionRepo');
const { sessionHolder } = require('./sessionGuard');
const runLog = require('./runLog');
const { isValidAvatarId, isValidSessionId } = require('../validation');
const { SERVER_EVENTS } = require('../../shared/events');

/** Rebroadcasts the score table. Called on join, leave and every score change. */
/**
 * Sends the room its scoreboard. Reads the roster fresh every time: a join can
 * land while a move holds its lock, and a client files a clear under the
 * group size this scoreboard last told it (hooks/useGameEvents.ts).
 */
const updatePlayerStatsInRoom = async (room) => {
    if (!room) return;
    const playersInRoom = await roomRepo.getPlayers(room);
    if (!playersInRoom) return;

    const playerStates = await Promise.all(
        playersInRoom.map(playerId => playerRepo.getState(playerId))
    );

    const updatedStats = playerStates
        .filter(playerState => playerState && playerState.name)
        .map(playerState => ({
            name: playerState.name,
            // '' stores "anonymous"; the payload says null.
            avatar: playerState.avatar || null,
            score: parseInt(playerState.score || '0', 10) || 0
        }));

    io.to(room).emit(SERVER_EVENTS.PLAYER_STATS_UPDATE, updatedStats);
}

/**
 * How long a room's scoreboard waits before it is sent again from a move.
 * Each send reads every player's record, so a burst of clicks used to cost a
 * read per player per click on a plan metered in operations per second.
 */
const STATS_COALESCE_MS = 500;

/** Rooms whose scoreboard went out within the window, and whether a move has scored since. */
const statsWindows = new Map();

/**
 * The scoreboard after a scoring move. The first move in a quiet room sends it
 * at once; moves inside the window that follows are folded into ONE send at
 * its end, read fresh then, so the last score always arrives. Moves only —
 * joins, leaves and resets keep calling updatePlayerStatsInRoom directly.
 * In-process state, which is safe because every socket lives in this process.
 *
 * `immediate` is for the move that ends the game: its scoreboard must go out
 * BEFORE the win, never folded into a send after it, because the client files
 * the clear under the group size the last scoreboard showed.
 */
const queuePlayerStatsUpdate = async (room, { immediate = false } = {}) => {
    if (!room) return;
    const open = statsWindows.get(room);
    if (open) {
        if (!immediate) {
            open.pending = true;
            return;
        }
        // Sent now and fresh, so the window owes nothing at its end.
        open.pending = false;
        await updatePlayerStatsInRoom(room);
        return;
    }

    const batch = { pending: false, timer: null };
    const closeWindow = () => {
        if (!batch.pending) {
            statsWindows.delete(room);
            return;
        }
        batch.pending = false;
        batch.timer = setTimeout(closeWindow, STATS_COALESCE_MS);
        batch.timer.unref?.();
        updatePlayerStatsInRoom(room).catch((error) => console.error('Scoreboard update dropped:', error.message));
    };
    statsWindows.set(room, batch);
    batch.timer = setTimeout(closeWindow, STATS_COALESCE_MS);
    batch.timer.unref?.();

    await updatePlayerStatsInRoom(room);
};

/** Drops every open batch and its pending send. For tests that count Redis commands. */
const cancelQueuedStatsUpdates = () => {
    for (const batch of statsWindows.values()) clearTimeout(batch.timer);
    statsWindows.clear();
};

const resetPlayerScores = async (room) => {
    if (!room) return;
    const playersInRoom = await roomRepo.getPlayers(room);
    if (!playersInRoom) return;

    await Promise.all(playersInRoom.map(playerId => playerRepo.resetScore(playerId)));
}

/**
 * Puts a returning racer back into a PVP game in progress. The board, progress
 * and win/loss flags live under this player's slot, addressed by socket id, so
 * a reload has to repoint the slot. Sends what `startPvpGame` sends. Returns
 * false when there is nothing to restore.
 */
const restorePvpRacer = async (room, socketId, roomState, previousSocketId) => {
    if (roomState.pvpStarted !== 'true') return false;

    // Slots are addressed by socket, so look up by who used to hold it.
    const slot = roomRepo.pvpSlotOf(roomState, previousSocketId);
    if (slot === undefined) return false;

    const { gameOverKey, gameWonKey, socketKey, endedAtKey } = pvpPlayerFields(slot);
    const board = roomRepo.pvpBoardFrom(roomState, slot);
    if (!board) return false;

    const opponent = pvpPlayerFields(slot === 0 ? 1 : 0);
    const opponentName = (await playerRepo.getName(roomState[opponent.socketKey])) || 'Opponent';
    const opponentAvatar = await playerRepo.getAvatar(roomState[opponent.socketKey]);
    const opponentProgress = parseInt(roomState[opponent.progressKey], 10) || 0;

    /*
     * Rebuilt from the ROOM: `removePlayer` already deleted the old record.
     * `pvpPlayerIndex` is load-bearing: pvp.js silently ignores every click
     * from a socket it cannot place.
     */
    // Outcomes are addressed by socket too. Otherwise a returning winner sees
    // their own previous socket announced as the opponent who beat them.
    const winnerSocket = roomState.winnerSocket === previousSocketId ? socketId : roomState.winnerSocket;
    await roomRepo.setFields(room, {
        [socketKey]: socketId,
        ...(roomState.winnerSocket === previousSocketId && { winnerSocket }),
    });
    await playerRepo.setFields(socketId, {
        pvpPlayerIndex: slot.toString(),
        opponentName,
        opponentAvatar: opponentAvatar || '',
    });
    const totalSafeCells = parseInt(roomState.totalSafeCells, 10) || 0;
    const ownGameOver = roomState[gameOverKey] === 'true';
    const ownGameWon = roomState[gameWonKey] === 'true';

    // A detonation stops just this player; an outright win stops both. Preserve
    // the timestamp from that event rather than restarting the clock on reload.
    io.to(socketId).emit(SERVER_EVENTS.GAME_CLOCK, replayClockOf({
        ...roomState,
        endedAt: roomState.winnerSocket ? roomState.endedAt : roomState[endedAtKey],
    }));

    // pvpStarted first: it takes the client out of the lobby.
    io.to(socketId).emit(SERVER_EVENTS.PVP_GAME_STARTED, { totalSafeCells });

    io.to(socketId).emit(SERVER_EVENTS.PVP_BOARD_UPDATE, {
        /*
         * Revealed only once the RACE is over, as game/pvp.js does on detonation:
         * a racer can `resetMyBoard` and race the same layout, so revealing here
         * would be the die-and-read exploit with a reload in place of the reset.
         */
        board: projectBoard(board, {
            revealMines: ownGameWon || Boolean(roomState.winnerSocket),
        }),
        playerIndex: slot,
        opponentName,
        opponentAvatar,
        opponentProgress,
        totalSafeCells,
        // A mine hit and the race winner are independent: a completed race
        // replays the winner below, so the board snapshot must retain both.
        gameOver: ownGameOver,
    });

    // Catch them up on an outcome that landed while they were gone.
    if (winnerSocket === socketId && !ownGameWon) {
        io.to(socketId).emit(SERVER_EVENTS.PVP_OPPONENT_DISCONNECTED, {
            winnerSocket,
            winnerName: await playerRepo.getName(socketId) || 'You',
        });
    } else if (winnerSocket) {
        io.to(socketId).emit(SERVER_EVENTS.PVP_PLAYER_WON, {
            winnerSocket,
            winnerName: await playerRepo.getName(winnerSocket) || 'Someone',
            replay: true,
        });
    } else if (ownGameOver) {
        io.to(socketId).emit(SERVER_EVENTS.PVP_GAME_OVER);
    }

    if (!winnerSocket && roomState[opponent.gameOverKey] === 'true') {
        io.to(socketId).emit(SERVER_EVENTS.PVP_OPPONENT_FAILED);
    }

    return true;
};

/**
 * Adds a player to a room, or restores one that reconnected. When `sessionId`
 * (the browser's persistent id) already points at a different socket, this is
 * a reconnect: the old socket's place in the room is handed to the new one.
 */
const addPlayerToRoom = async (room, socketId, name, sessionId, avatar, onJoined) => {
    // A connect-time snapshot from socket.data.user; validated so only catalog ids are stored.
    const storedAvatar = isValidAvatarId(avatar) ? avatar : '';

    // Rejoining cancels any grace period the room was counting down.
    await roomRepo.touch(room);

    // Was this browser previously here under a different socket?
    let reconnectedFrom = null;
    /*
     * The score owed to this browser, taken off its session. Only a join the
     * resume guard below accepts reads it, so a takeover cannot inherit one.
     */
    let carriedScore = 0;
    if (isValidSessionId(sessionId)) {
        const { socketId: holder, live } = await sessionHolder(sessionId);

        /*
         * A session whose socket is STILL CONNECTED is being taken, not
         * returned to: the id is the only credential, so anyone holding one
         * could evict the player using it. Every genuine return (reload,
         * dropped network, closed tab) leaves that socket disconnected. The
         * second client still joins, as itself.
         */
        if (!(live && holder !== socketId)) {
            if (holder && holder !== socketId) {
                reconnectedFrom = holder;
                await playerRepo.remove(holder);
            }
            /*
             * Taken BEFORE the save below rewrites the session hash, and
             * against the run being rejoined: a stash from before a reset
             * belongs to no current game.
             */
            const run = (await roomRepo.getField(room, 'startedAt')) || '';
            carriedScore = await sessionRepo.takeScore(sessionId, room, run);
            await sessionRepo.save(sessionId, { room, name, socketId });
        }
    }

    const playerExists = await playerRepo.exists(socketId);
    if (!playerExists) {
        await playerRepo.create(socketId, { room, name, sessionId, avatar: storedAvatar });
    } else {
        // Rejoining under a different name is allowed; the avatar overwrites too, '' included.
        await playerRepo.setFields(socketId, {
            room,
            name,
            avatar: storedAvatar,
            sessionId: sessionId || '',
        });
    }

    /*
     * Everything else a reconnect carries across is below; the score is the
     * one thing that outlived nothing, so it comes back from the session.
     */
    if (carriedScore) await playerRepo.setScore(socketId, carriedScore);

    const roomState = await roomRepo.getState(room);
    const mode = roomState.mode || 'co-op';

    // Send the rules before replaying the board and its terminal summary.
    if (mode !== 'co-op') {
        io.to(socketId).emit(SERVER_EVENTS.COOP_LIVES, { room, relaxed: roomState.relaxed === 'true',
            livesRemaining: Number(roomState.livesRemaining ?? (roomState.relaxed === 'true' ? 3 : 1)) });
    }

    // A reconnecting host keeps the host role.
    if (reconnectedFrom && roomState.hostSocket === reconnectedFrom) {
        await roomRepo.setFields(room, { hostSocket: socketId });
    }

    const roomPlayers = roomRepo.playersFrom(roomState);

    if (reconnectedFrom && roomPlayers.includes(reconnectedFrom)) {
        // Take the old socket's slot; in PVP an extra player would be rejected.
        roomPlayers[roomPlayers.indexOf(reconnectedFrom)] = socketId;
        await roomRepo.setPlayers(room, roomPlayers);
    } else if (!roomPlayers.includes(socketId)) {
        roomPlayers.push(socketId);
        // Now, in case the move in progress wins; and again under the lock, in case it is the first.
        if (roomPlayers.length > 1) runLog.markShared(room);
        await roomRepo.setPlayers(room, roomPlayers);
    }

    if (mode === 'co-op') {
        // A join publishes a full board and outcome. Read and send them under
        // the same lock as moves/reset so an old win cannot follow resetEveryone.
        // The route's membership lock is outermost; actions never take it.
        return roomRepo.withActionLock(room, socketId, async () => {
            // Under the lock too: a first move in progress starts its log from the roster before this join.
            if (reconnectedFrom) runLog.handOver(room, reconnectedFrom, socketId);
            if (roomPlayers.length > 1) runLog.markShared(room);
            const snapshot = await roomRepo.getState(room);
            io.to(socketId).emit(SERVER_EVENTS.COOP_LIVES, { room, relaxed: snapshot.relaxed === 'true',
                livesRemaining: Number(snapshot.livesRemaining ?? (snapshot.relaxed === 'true' ? 3 : 1)) });
            if (onJoined) await onJoined();
            io.to(socketId).emit(SERVER_EVENTS.GAME_CLOCK, replayClockOf(snapshot));
            // Group size must precede a terminal replay, which files a best time.
            await updatePlayerStatsInRoom(room);
            const isOver = snapshot.gameOver === 'true' || snapshot.gameWon === 'true';
            io.to(room).emit(SERVER_EVENTS.BOARD_UPDATE,
                projectBoard(roomRepo.boardFrom(snapshot), { revealMines: isOver }));
            if (snapshot.gameWon === 'true') {
                io.to(socketId).emit(SERVER_EVENTS.GAME_WON, { replay: true });
            }
            if (snapshot.gameOver === 'true') {
                io.to(socketId).emit(SERVER_EVENTS.GAME_OVER, snapshot.gameOverName || 'Someone');
            }
        });
    }

    // The arrival must learn the room's dimensions/rules before an outcome
    // triggers client-side records. The route owns the success response.
    if (onJoined) await onJoined();

    // A late join or reconnect picks up the running clock, which is why it is stored as timestamps.
    io.to(socketId).emit(SERVER_EVENTS.GAME_CLOCK, replayClockOf(roomState));

    // Group size is part of the best-time key, so restore it before any win.
    await updatePlayerStatsInRoom(room);

    if (mode === 'pvp') {
        const restored = reconnectedFrom
            ? await restorePvpRacer(room, socketId, roomState, reconnectedFrom)
            : false;

        if (!restored) {
            // Nothing in flight for this socket: the lobby's empty board.
            const numRows = parseInt(roomState.numRows, 10);
            const numCols = parseInt(roomState.numCols, 10);
            const emptyBoard = createEmptyBoard(numRows, numCols);
            io.to(socketId).emit(SERVER_EVENTS.BOARD_UPDATE, emptyBoard);
        }
    }

    // Replay only after the snapshot is complete, and only to the arrival.
    if (roomState.gameWon === 'true') {
        io.to(socketId).emit(SERVER_EVENTS.GAME_WON, { replay: true });
    }
    if (roomState.gameOver === 'true') {
        io.to(socketId).emit(SERVER_EVENTS.GAME_OVER, roomState.gameOverName || 'Someone');
    }
}

const removePlayer = async (socket, socketId) => {
    const playerExists = await playerRepo.exists(socketId);
    if (!playerExists) return;

    const room = await playerRepo.getRoom(socketId);
    if (!room) return;

    return roomRepo.withJoinLock(room, socketId, async () => {
        const roomState = await roomRepo.getState(room);
        if (!roomState || !roomState.players) {
            // Room already gone; just clean up the player.
            socket.leave(room);
            await playerRepo.remove(socketId);
            return;
        }

        const playersInRoom = roomRepo.playersFrom(roomState);
        const mode = roomState.mode || 'co-op';

        if (playersInRoom && playersInRoom.includes(socketId)) {
            const index = playersInRoom.indexOf(socketId);
            if (index > -1) {
                playersInRoom.splice(index, 1);
            }

            // Persist the departure before deciding what happens to the room.
            await roomRepo.setPlayers(room, playersInRoom);

            // Kept briefly so a dropped player can reconnect straight back.
            if (playersInRoom.length === 0) {
                await roomRepo.startGracePeriod(room);
            } else {
                // A reload is a disconnect too, so the forfeit waits; see pvpForfeit.js.
                if (mode === 'pvp' && roomState.pvpStarted === 'true' && !roomState.winnerSocket) {
                    const player1Won = roomState.player1GameWon === 'true';
                    const player2Won = roomState.player2GameWon === 'true';
                    if (!player1Won && !player2Won) {
                        scheduleForfeit(room, playersInRoom[0]);
                    }
                }

                // Dropping out of the lobby puts the survivor back in the waiting state.
                if (mode === 'pvp' && roomState.pvpStarted !== 'true') {
                    const remainingPlayer = playersInRoom[0];

                    if (roomState.hostSocket === socketId) {
                        await roomRepo.setFields(room, { hostSocket: remainingPlayer });
                        io.to(remainingPlayer).emit(SERVER_EVENTS.PVP_HOST_TRANSFERRED);
                    }

                    io.to(remainingPlayer).emit(SERVER_EVENTS.PVP_OPPONENT_LEFT_BEFORE_START);
                }

                await updatePlayerStatsInRoom(room);
                // Clears this player's hover on everyone else's board.
                socket.to(room).emit(SERVER_EVENTS.PLAYER_LEFT, socketId);
            }
        }
        socket.leave(room);

        /*
         * Keep the score for a reload, but only for a session that could still
         * resume INTO this room on this socket, which is what `offerResume` will
         * ask. A deliberate leave reaches here too, after `playerLeave` ran
         * forgetRoom; a stash then would let the leaver walk back in on their old
         * score. The socket check stops a second tab on the same session banking
         * ITS score. The run stamp keeps the score to the game it was earned in;
         * see `stashScore`.
         */
        const sessionId = await playerRepo.getField(socketId, 'sessionId');
        if (sessionId) {
            const score = await playerRepo.getScore(socketId);
            const session = await sessionRepo.getState(sessionId);
            const resumable = session.room === room && session.socketId === socketId;
            const run = roomState.startedAt || '';
            if (score > 0 && resumable) await sessionRepo.stashScore(sessionId, { room, score, run });
        }

        await playerRepo.remove(socketId);
    });
}

module.exports = {
    updatePlayerStatsInRoom,
    queuePlayerStatsUpdate,
    cancelQueuedStatsUpdates,
    STATS_COALESCE_MS,
    resetPlayerScores,
    addPlayerToRoom,
    removePlayer,
};
