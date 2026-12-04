/**
 * Mode dispatch for cell actions: the only place that decides co-op vs PVP.
 * Every action runs under a lock (overlapping board writes erase each other);
 * co-op's is per ROOM, PVP's per PLAYER so the racers are not serialised. State
 * read before the lock is stale, so nothing is read before it but the mode
 * (and in PVP the player's slot, which picks the lock key); the room hash is
 * read once, inside the lock, and THAT snapshot goes to the mode module.
 */

const coop = require('./coop');
const pvp = require('./pvp');
const roomRepo = require('../data/roomRepo');
const playerRepo = require('../data/playerRepo');
const { pvpIndexOf } = require('../domain/pvpPlayer');

/** Rooms created before `mode` existed have no such field; those are co-op. */
const modeOf = (roomState) => (roomState && roomState.mode) || 'co-op';

/**
 * The mode alone, which is all dispatch needs. Not the whole hash: that holds
 * every board in the room (three in PVP), and the move reads it again under
 * its lock anyway.
 */
const readMode = async (room) => modeOf({ mode: await roomRepo.getField(room, 'mode') });

/**
 * The mode the route's guard already read, when it read one; a room never
 * changes mode, so that answer is as good as a fresh one and saves a read per
 * click. Called without one (or for a room too old to store it), it reads.
 */
const modeFor = async (room, knownMode) => (knownMode ? knownMode : await readMode(room));

/**
 * Runs a PVP move under that player's lock with room state read inside.
 * The index alone is safe to read before the lock: startPvpGame writes it once
 * and it picks the lock key. No index means no lock and no board; pvp.js refuses.
 */
const withPvpMove = async (room, socketId, run) => {
    // Read once, before the lock, to pick the lock key; the move's scores are
    // increments, so nothing else in the record is needed under it.
    const playerData = await playerRepo.getState(socketId);
    const playerIndex = pvpIndexOf(playerData);
    if (playerIndex === null) return await run(await roomRepo.getState(room), playerData);

    return await roomRepo.withPvpActionLock(room, playerIndex, socketId, async () => {
        const fresh = await roomRepo.getState(room);
        /*
         * The record read above can be stale by now: a move queued behind
         * another, its socket dropped, and a reconnect took the slot over.
         * The room's slot, read under the lock, says who owns that board now;
         * a socket that no longer holds it touches nothing.
         */
        if (roomRepo.pvpSlotOf(fresh, socketId) !== playerIndex) return;
        return await run(fresh, playerData);
    });
};

const openCell = async (row, col, room, socketId, knownMode) => {
    if ((await modeFor(room, knownMode)) === 'pvp') {
        return await withPvpMove(room, socketId, (fresh, playerData) =>
            pvp.openCell(row, col, room, socketId, fresh, playerData));
    }

    // The score is an increment (HINCRBY), so two clicks from one player cannot lose a point.
    return await roomRepo.withActionLock(room, socketId, async () =>
        await coop.openCell(row, col, room, socketId, await roomRepo.getState(room)));
};

const chordCell = async (row, col, room, socketId, knownMode) => {
    if ((await modeFor(room, knownMode)) === 'pvp') {
        return await withPvpMove(room, socketId, (fresh, playerData) =>
            pvp.chordCell(row, col, room, socketId, fresh, playerData));
    }

    return await roomRepo.withActionLock(room, socketId, async () =>
        await coop.chordCell(row, col, room, socketId, await roomRepo.getState(room)));
};

const toggleFlag = async (row, col, room, socketId, knownMode) => {
    if ((await modeFor(room, knownMode)) === 'pvp') {
        return await withPvpMove(room, socketId, (fresh, playerData) =>
            pvp.toggleFlag(row, col, room, socketId, fresh, playerData));
    }

    return await roomRepo.withActionLock(room, socketId, async () =>
        await coop.toggleFlag(row, col, room, socketId, await roomRepo.getState(room)));
};

module.exports = { openCell, chordCell, toggleFlag, modeOf };
