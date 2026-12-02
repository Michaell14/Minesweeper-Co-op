/**
 * Mode dispatch in server/game/index.js: each action reaches the right mode
 * module with the arguments it expects, including the legacy no-mode case.
 * Co-op takes the room's action lock here, so these cover that it is held
 * around the call and released after; whether it stops one move erasing
 * another is coopConcurrency.test.js's job.
 */

jest.mock('../game/coop', () => ({
    openCell: jest.fn(),
    chordCell: jest.fn(),
    toggleFlag: jest.fn(),
}));

jest.mock('../game/pvp', () => ({
    openCell: jest.fn(),
    chordCell: jest.fn(),
    toggleFlag: jest.fn(),
}));

const coop = require('../game/coop');
const pvp = require('../game/pvp');
const { openCell, chordCell, toggleFlag, modeOf } = require('../game');
const { redisClient } = require('../utils/initializeRedisClient');
const { lockedBy, releasedLock } = require('./setup/lockAssertions');

let client;

beforeEach(async () => {
    client = await redisClient;
    jest.clearAllMocks();
    client.hGet.mockResolvedValue('7'); // player score
    client.set.mockResolvedValue('OK'); // action lock acquired
    client.del.mockResolvedValue(1);
});

const ACTION_LOCK = 'action_lock:r1';

/**
 * Dispatch reads the room's `mode` alone before the lock (an hGet, not the
 * whole hash); every other hGet in these moves is the player's score.
 */
const modeAndScore = (mode) =>
    client.hGet.mockImplementation(async (_key, field) => (field === 'mode' ? (mode ?? null) : '7'));

const withMode = (mode) => {
    const roomState = mode === undefined ? { numRows: '9' } : { mode, numRows: '9' };
    client.hGetAll.mockResolvedValue(roomState);
    modeAndScore(mode);
    return roomState;
};

/** A pvp room where the acting socket holds `pvpPlayerIndex` (a Redis string). */
const withPvpPlayer = (pvpPlayerIndex) => {
    const roomState = { mode: 'pvp', numRows: '9' };
    client.hGetAll.mockImplementation(async (key) =>
        key.startsWith('room:') ? roomState : { name: 'P', score: '7', pvpPlayerIndex }
    );
    modeAndScore('pvp');
    return roomState;
};

/** Every full read of the room hash, in call order. */
const roomReads = () =>
    client.hGetAll.mock.calls
        .map(([key], i) => ({ key, order: client.hGetAll.mock.invocationCallOrder[i] }))
        .filter(({ key }) => key === 'room:r1');

describe('modeOf', () => {
    test('reads the mode field', () => {
        expect(modeOf({ mode: 'pvp' })).toBe('pvp');
        expect(modeOf({ mode: 'co-op' })).toBe('co-op');
    });

    test.each([
        ['a room with no mode field (created before PVP existed)', {}],
        ['an empty room state', undefined],
        ['a null room state', null],
    ])('defaults to co-op for %s', (_label, roomState) => {
        expect(modeOf(roomState)).toBe('co-op');
    });
});

describe('openCell', () => {
    test('routes a pvp room to the pvp module with player state', async () => {
        const roomState = withMode('pvp');

        await openCell(3, 4, 'r1', 'sock-1');

        expect(coop.openCell).not.toHaveBeenCalled();
        expect(pvp.openCell).toHaveBeenCalledWith(3, 4, 'r1', 'sock-1', roomState, roomState);
    });

    test('routes a co-op room to the co-op module', async () => {
        const roomState = withMode('co-op');

        await openCell(3, 4, 'r1', 'sock-1');

        expect(pvp.openCell).not.toHaveBeenCalled();
        expect(coop.openCell).toHaveBeenCalledWith(3, 4, 'r1', 'sock-1', roomState);
    });

    test('routes a room with no mode field to co-op', async () => {
        withMode(undefined);

        await openCell(0, 0, 'r1', 'sock-1');

        expect(coop.openCell).toHaveBeenCalled();
        expect(pvp.openCell).not.toHaveBeenCalled();
    });

    test('does not read the player score: a move adds to it (HINCRBY) instead', async () => {
        withMode('co-op');

        await openCell(0, 0, 'r1', 'sock-1');

        expect(client.hGet).not.toHaveBeenCalledWith('player:sock-1', 'score');
        expect(client.hGetAll).toHaveBeenCalledWith('room:r1');
    });

    test('a co-op move does not read the player record — only PVP needs its slot', async () => {
        withMode('co-op');

        await openCell(0, 0, 'r1', 'sock-1');

        expect(client.hGetAll).not.toHaveBeenCalledWith('player:sock-1');
    });
});

/**
 * The room hash carries every board in the room — three in PVP — so each full
 * read is the expensive one. Dispatch needs only the mode, and the move reads
 * the hash under its lock anyway; a second, pre-lock copy was pure traffic.
 */
describe('what dispatch reads', () => {
    test.each([
        ['openCell', () => openCell(3, 4, 'r1', 'sock-1')],
        ['chordCell', () => chordCell(1, 2, 'r1', 'sock-1')],
        ['toggleFlag', () => toggleFlag(5, 5, 'r1', 'sock-1')],
    ])('co-op %s reads the whole room once, after taking the lock', async (_label, act) => {
        withMode('co-op');

        await act();

        const reads = roomReads();
        expect(reads).toHaveLength(1);
        expect(client.set.mock.invocationCallOrder[0]).toBeLessThan(reads[0].order);
    });

    test.each([
        ['openCell', () => openCell(3, 4, 'r1', 'sock-1')],
        ['chordCell', () => chordCell(1, 2, 'r1', 'sock-1')],
        ['toggleFlag', () => toggleFlag(5, 5, 'r1', 'sock-1')],
    ])('pvp %s reads the whole room once, after taking the lock', async (_label, act) => {
        withPvpPlayer('0');

        await act();

        const reads = roomReads();
        expect(reads).toHaveLength(1);
        expect(client.set.mock.invocationCallOrder[0]).toBeLessThan(reads[0].order);
    });

    test('decides the mode from the mode field alone', async () => {
        withMode('co-op');

        await chordCell(1, 2, 'r1', 'sock-1');

        expect(client.hGet).toHaveBeenCalledWith('room:r1', 'mode');
    });

    test.each([
        ['openCell', (mode) => openCell(3, 4, 'r1', 'sock-1', mode)],
        ['chordCell', (mode) => chordCell(1, 2, 'r1', 'sock-1', mode)],
        ['toggleFlag', (mode) => toggleFlag(5, 5, 'r1', 'sock-1', mode)],
    ])('%s reads no mode when the guard already read it', async (action, act) => {
        withPvpPlayer('0');

        await act('pvp');

        expect(client.hGet).not.toHaveBeenCalledWith('room:r1', 'mode');
        expect(pvp[action]).toHaveBeenCalled();
    });
});

describe('chordCell', () => {
    test('routes a pvp room to the pvp module', async () => {
        const roomState = withMode('pvp');

        await chordCell(1, 2, 'r1', 'sock-1');

        expect(coop.chordCell).not.toHaveBeenCalled();
        expect(pvp.chordCell).toHaveBeenCalledWith(1, 2, 'r1', 'sock-1', roomState, roomState);
    });

    test('routes a co-op room to the co-op module', async () => {
        const roomState = withMode('co-op');

        await chordCell(1, 2, 'r1', 'sock-1');

        expect(pvp.chordCell).not.toHaveBeenCalled();
        expect(coop.chordCell).toHaveBeenCalledWith(1, 2, 'r1', 'sock-1', roomState);
    });

    test('does not read player state', async () => {
        withMode('co-op');

        await chordCell(1, 2, 'r1', 'sock-1');

        expect(client.hGetAll).not.toHaveBeenCalledWith('player:sock-1');
    });
});

describe('the co-op action lock', () => {
    test.each([
        ['openCell', () => openCell(3, 4, 'r1', 'sock-1')],
        ['chordCell', () => chordCell(1, 2, 'r1', 'sock-1')],
        ['toggleFlag', () => toggleFlag(5, 5, 'r1', 'sock-1')],
    ])('%s takes it and gives it back', async (_label, act) => {
        withMode('co-op');

        await act();

        expect(client.set).toHaveBeenCalledWith(ACTION_LOCK, lockedBy('sock-1'), { NX: true, EX: 5 });
        expect(releasedLock(client, ACTION_LOCK)).toBe(true);
    });

    test('gives it back even when the move throws, or the room wedges', async () => {
        withMode('co-op');
        coop.openCell.mockRejectedValueOnce(new Error('boom'));

        await expect(openCell(3, 4, 'r1', 'sock-1')).rejects.toThrow('boom');

        expect(releasedLock(client, ACTION_LOCK)).toBe(true);
    });

    test('hands the mode module the snapshot read UNDER the lock, not one from before it', async () => {
        // The pre-lock read only decides the mode; acting on it is the whole bug.
        const forTheMove = { mode: 'co-op', tag: 'under-lock' };
        modeAndScore('co-op');
        client.hGetAll.mockResolvedValueOnce(forTheMove);

        await chordCell(1, 2, 'r1', 'sock-1');

        expect(coop.chordCell).toHaveBeenCalledWith(1, 2, 'r1', 'sock-1', forTheMove);
        expect(client.set.mock.invocationCallOrder[0]).toBeLessThan(roomReads()[0].order);
    });

    test('a pvp room does not take the ROOM lock — the two players race by design', async () => {
        withPvpPlayer('0');

        await openCell(3, 4, 'r1', 'sock-1');

        expect(client.set).not.toHaveBeenCalledWith(ACTION_LOCK, expect.anything(), expect.anything());
    });
});

/** PVP players own separate boards, so each is serialised against ONLY themselves. */
describe('the pvp per-player action lock', () => {
    test.each([
        ['openCell', () => openCell(3, 4, 'r1', 'sock-1')],
        ['chordCell', () => chordCell(1, 2, 'r1', 'sock-1')],
        ['toggleFlag', () => toggleFlag(5, 5, 'r1', 'sock-1')],
    ])('%s takes the acting player lock and gives it back', async (_label, act) => {
        withPvpPlayer('0');

        await act();

        expect(client.set).toHaveBeenCalledWith('action_lock:r1:p0', lockedBy('sock-1'), { NX: true, EX: 5 });
        expect(releasedLock(client, 'action_lock:r1:p0')).toBe(true);
    });

    test('player two locks a different key, so neither ever waits on the other', async () => {
        withPvpPlayer('1');

        await openCell(3, 4, 'r1', 'sock-1');

        expect(client.set).toHaveBeenCalledWith('action_lock:r1:p1', lockedBy('sock-1'), { NX: true, EX: 5 });
        expect(client.set).not.toHaveBeenCalledWith('action_lock:r1:p0', expect.anything(), expect.anything());
    });

    test('index 0 is locked, not skipped — pvpPlayerIndex is the string "0"', async () => {
        // '0' is truthy as a Redis string but 0 is falsy as a number.
        withPvpPlayer('0');

        await openCell(3, 4, 'r1', 'sock-1');

        expect(client.set).toHaveBeenCalledWith('action_lock:r1:p0', lockedBy('sock-1'), { NX: true, EX: 5 });
    });

    test('a socket with no index gets no lock, and the move is refused downstream', async () => {
        withPvpPlayer(undefined);

        await openCell(3, 4, 'r1', 'sock-1');

        expect(client.set).not.toHaveBeenCalledWith(
            expect.stringContaining('action_lock:'), expect.anything(), expect.anything()
        );
        expect(pvp.openCell).toHaveBeenCalled();
    });
});

describe('toggleFlag', () => {
    test('routes a pvp room to the pvp module', async () => {
        const roomState = withMode('pvp');

        await toggleFlag(5, 5, 'r1', 'sock-1');

        expect(coop.toggleFlag).not.toHaveBeenCalled();
        expect(pvp.toggleFlag).toHaveBeenCalledWith(5, 5, 'r1', 'sock-1', roomState, roomState);
    });

    test('routes a co-op room to the co-op module', async () => {
        const roomState = withMode('co-op');

        await toggleFlag(5, 5, 'r1', 'sock-1');

        expect(pvp.toggleFlag).not.toHaveBeenCalled();
        expect(coop.toggleFlag).toHaveBeenCalledWith(5, 5, 'r1', 'sock-1', roomState);
    });
});
