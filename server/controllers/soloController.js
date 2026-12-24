/**
 * Solo play: an ordinary sudden-death co-op room of one, created by the first
 * click. Nothing marks it as solo, so a shared link turns it into co-op.
 */

const { createRoom } = require('../utils/gameUtils');
const { addPlayerToRoom } = require('../utils/playerUtils');
const { displayNameFor } = require('../utils/playerIdentity');
const { mintRoomCode } = require('../utils/roomCodes');
const { isValidPlayerName, isValidBoardConfig, isValidCoordinate } = require('../validation');
const playerRepo = require('../data/playerRepo');
const roomRepo = require('../data/roomRepo');
const { openCell } = require('../game');
const { SERVER_EVENTS } = require('../../shared/events');

const GUEST_NAME = 'Guest';

const startSolo = async ({ socket, numRows, numCols, numMines, row, col, name }) => {
    // Set before the first await: two clicks ahead of the first reply must not open two rooms.
    if (socket.data.soloStarting) return;
    socket.data.soloStarting = true;
    let room = null;
    try {
        const displayName = displayNameFor(socket, name) || GUEST_NAME;
        const refused =
            !isValidPlayerName(displayName) ||
            !Number.isInteger(numRows) || !Number.isInteger(numCols) || !Number.isInteger(numMines) ||
            !isValidBoardConfig(numRows, numCols, numMines) ||
            !isValidCoordinate(row, col) || row >= numRows || col >= numCols ||
            // Already in a room: this would strand them in two.
            (await playerRepo.exists(socket.id));
        if (refused) {
            socket.emit(SERVER_EVENTS.SOLO_ERROR);
            return;
        }

        room = await mintRoomCode('SOLO');
        await createRoom(room, numRows, numCols, numMines, 'co-op');
        socket.join(room);
        await addPlayerToRoom(room, socket.id, displayName, socket.handshake.auth?.sessionId, socket.data?.user?.avatar);
        socket.emit(SERVER_EVENTS.JOIN_ROOM_SUCCESS, { room, mode: 'co-op', numRows, numCols, numMines });
    } catch (error) {
        console.error('Error in startSolo:', error);
        // A leftover player record reads as "in a room" and blocks any retry.
        if (room) {
            socket.leave(room);
            await playerRepo.remove(socket.id).catch(() => {});
        }
        socket.emit(SERVER_EVENTS.SOLO_ERROR);
        return;
    } finally {
        socket.data.soloStarting = false;
    }

    // They are in the room now: a failure here costs the click, not the game.
    try {
        await openCell(row, col, room, socket.id, 'co-op');
    } catch (error) {
        console.error('Error opening the first solo cell:', error);
        // Or the retry waits for the lock to expire.
        await roomRepo.releaseInitLock(room).catch(() => {});
    }
};

module.exports = { startSolo };
