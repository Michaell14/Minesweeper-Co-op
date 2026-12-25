/**
 * Cell actions and the room-wide controls beside them. Every route is guarded
 * and validated, so only the call is left. Mode dispatch lives in
 * `game/index.js`, which takes the matching lock; the cell actions hand it the
 * mode their guard already read, so it costs no read of its own.
 */

const { openCell, chordCell, toggleFlag } = require('../game');
const { resetGame } = require('../utils/gameUtils');
const { shareRun } = require('../utils/runRecorder');
const playerRepo = require('../data/playerRepo');
const { SERVER_EVENTS } = require('../../shared/events');

const open = async ({ socket, payload, roomState }) =>
    await openCell(payload.row, payload.col, payload.room, socket.id, roomState?.mode);

const chord = async ({ socket, payload, roomState }) =>
    await chordCell(payload.row, payload.col, payload.room, socket.id, roomState?.mode);

const flag = async ({ socket, payload, roomState }) =>
    await toggleFlag(payload.row, payload.col, payload.room, socket.id, roomState?.mode);

const reset = async ({ payload }) => await resetGame(payload.room);

/** Cosmetic; fanned out to the sender as well as the room. */
const confetti = async ({ io, payload }) =>
    io.to(payload.room).emit(SERVER_EVENTS.RECEIVE_CONFETTI);

/** Answers the sender alone, null included, so the button can stop waiting. */
const share = async ({ socket, payload }) => {
    let id = null;
    try {
        const name = (await playerRepo.getName(socket.id)) || 'Guest';
        id = await shareRun(payload.room, { user: socket.data?.user, name, runId: payload.runId });
    } catch (error) {
        console.error('Error sharing a replay:', error.message);
    }
    socket.emit(SERVER_EVENTS.REPLAY_SAVED, { room: payload.room, id, runId: payload.runId });
};

module.exports = { open, chord, flag, reset, confetti, share };
