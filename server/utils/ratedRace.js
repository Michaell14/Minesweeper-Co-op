/**
 * Ranked races. A quick match is rated when both players are signed in on
 * different accounts, and only its first race: a rematch would let two
 * friends trade wins. Best-effort, like statsRecorder.
 */

const { io } = require('./initializeClient');
const { isDbEnabled } = require('./initializePgClient');
const roomRepo = require('../data/roomRepo');
const ratingsRepo = require('../data/ratingsRepo');
const { socketIdsOf } = require('./presence');
const { SERVER_EVENTS } = require('../../shared/events');

const accountOf = (socketId) => io.sockets?.sockets?.get(socketId)?.data?.user?.id ?? null;

/** Whether these two sockets may play a rated race. */
const canRate = (a, b) => {
    const [first, second] = [accountOf(a), accountOf(b)];
    return isDbEnabled() && Boolean(first && second) && first !== second;
};

/** The fields a starting race stores. Reads who is in the slots NOW: the lobby may have changed hands. */
const ratedFieldsFor = (roomState, player1Socket, player2Socket) => {
    const rated = roomState.ratable === 'true' && canRate(player1Socket, player2Socket);
    return {
        ratable: '',
        ratedPlayer1: rated ? accountOf(player1Socket) : '',
        ratedPlayer2: rated ? accountOf(player2Socket) : '',
    };
};

const applyResult = async (winnerId, loserId) => {
    const result = await ratingsRepo.recordRace(winnerId, loserId);
    if (!result) return;
    for (const [userId, update] of [[winnerId, result.winner], [loserId, result.loser]]) {
        for (const socketId of socketIdsOf(userId)) io.to(socketId).emit(SERVER_EVENTS.RATING_UPDATE, update);
    }
};

/**
 * Settles the race for the winner's slot (0 or 1), once. Never throws. A
 * winning move calls this under its lock, so Postgres is not waited for.
 */
const settleRated = async (room, winnerSlot) => {
    try {
        if (!isDbEnabled() || (winnerSlot !== 0 && winnerSlot !== 1)) return;
        const { ratedPlayer1, ratedPlayer2 } = await roomRepo.getFields(room, ['ratedPlayer1', 'ratedPlayer2']);
        if (!ratedPlayer1 || !ratedPlayer2) return;
        // A forfeit and a winning move share no lock; the delete decides which one rates the race.
        if (!(await roomRepo.claimFields(room, ['ratedPlayer1', 'ratedPlayer2']))) return;

        const [winnerId, loserId] = winnerSlot === 0 ? [ratedPlayer1, ratedPlayer2] : [ratedPlayer2, ratedPlayer1];
        applyResult(winnerId, loserId).catch((error) => console.error('Rating dropped:', error.message));
    } catch (error) {
        console.error('Rating dropped:', error.message);
    }
};

module.exports = { canRate, ratedFieldsFor, settleRated };
