/**
 * The Redis key schema and repositories. A mistyped key is a silent no-op, so
 * these lock the exact production strings; changing one is a data migration.
 */

const keys = require('../data/keys');
const roomRepo = require('../data/roomRepo');
const playerRepo = require('../data/playerRepo');
const { encodeBoard } = require('../domain/boardCodec');
const { redisClient } = require('../utils/initializeRedisClient');
const { lockedBy, releasedLock } = require('./setup/lockAssertions');

let client;

beforeEach(async () => {
    client = await redisClient;
    jest.clearAllMocks();
});

describe('keys', () => {
    test('room and player keys match the deployed format', () => {
        expect(keys.roomKey('abc')).toBe('room:abc');
        expect(keys.playerKey('sock-1')).toBe('player:sock-1');
    });

    test('lock keys match the deployed format', () => {
        expect(keys.initLockKey('abc')).toBe('init_lock:abc');
        expect(keys.winnerLockKey('abc')).toBe('winner_lock:abc');
        expect(keys.actionLockKey('abc')).toBe('action_lock:abc');
    });

    test('the pvp action lock is keyed per PLAYER, and never collides with the co-op one', () => {
        expect(keys.pvpActionLockKey('abc', 0)).toBe('action_lock:abc:p0');
        expect(keys.pvpActionLockKey('abc', 1)).toBe('action_lock:abc:p1');
        // Racers sharing a key would stop PVP being a race.
        expect(keys.pvpActionLockKey('abc', 0)).not.toBe(keys.pvpActionLockKey('abc', 1));
        expect(keys.pvpActionLockKey('abc', 0)).not.toBe(keys.actionLockKey('abc'));
    });

    test('PVP fields are ONE-based while the player index is zero-based', () => {
        // Wrong here silently points a player at their opponent's board.
        expect(keys.pvpPlayerFields(0)).toEqual({
            boardKey: 'player1Board',
            initializedKey: 'player1Initialized',
            gameOverKey: 'player1GameOver',
            gameWonKey: 'player1GameWon',
            endedAtKey: 'player1EndedAt',
            progressKey: 'player1Progress',
            socketKey: 'player1Socket',
        });
        expect(keys.pvpPlayerFields(1).boardKey).toBe('player2Board');
    });

    test('TTLs are 24h for data, 10s for locks and 10min for the room grace period', () => {
        expect(keys.ROOM_TTL_SECONDS).toBe(86400);
        expect(keys.PLAYER_TTL_SECONDS).toBe(86400);
        expect(keys.LOCK_TTL_SECONDS).toBe(10);
        expect(keys.ROOM_GRACE_PERIOD_SECONDS).toBe(600);
    });

    test('the action lock leases for less than the others, since every move takes one', () => {
        // A process dying with it held blocks the room this long.
        expect(keys.ACTION_LOCK_TTL_SECONDS).toBe(5);
        expect(keys.ACTION_LOCK_TTL_SECONDS).toBeLessThan(keys.LOCK_TTL_SECONDS);
    });

    test('session keys match the deployed format', () => {
        expect(keys.sessionKey('abc')).toBe('session:abc');
    });
});

describe('roomRepo', () => {
    test('reads and writes go to the room hash', async () => {
        client.hGetAll.mockResolvedValue({ mode: 'pvp' });

        expect(await roomRepo.getState('r1')).toEqual({ mode: 'pvp' });
        expect(client.hGetAll).toHaveBeenCalledWith('room:r1');

        await roomRepo.setFields('r1', { gameOver: 'true' });
        expect(client.hSet).toHaveBeenCalledWith('room:r1', { gameOver: 'true' });
    });

    test('create writes the hash and starts the 24h expiry', async () => {
        await roomRepo.create('r1', { mode: 'co-op' });

        expect(client.hSet).toHaveBeenCalledWith('room:r1', { mode: 'co-op' });
        expect(client.expire).toHaveBeenCalledWith('room:r1', 86400);
    });

    test('getPlayers parses the JSON list', async () => {
        client.hGet.mockResolvedValue(JSON.stringify(['a', 'b']));

        expect(await roomRepo.getPlayers('r1')).toEqual(['a', 'b']);
        expect(client.hGet).toHaveBeenCalledWith('room:r1', 'players');
    });

    test.each([
        ['a missing field', undefined],
        ['an empty string', ''],
        ['malformed JSON', 'not json'],
        ['a non-array value', '{"a":1}'],
    ])('getPlayers returns [] for %s', async (_label, raw) => {
        client.hGet.mockResolvedValue(raw);

        expect(await roomRepo.getPlayers('r1')).toEqual([]);
    });

    test('opponentOf finds the other socket, or undefined when alone', async () => {
        client.hGet.mockResolvedValue(JSON.stringify(['a', 'b']));
        expect(await roomRepo.opponentOf('r1', 'a')).toBe('b');

        client.hGet.mockResolvedValue(JSON.stringify(['a']));
        expect(await roomRepo.opponentOf('r1', 'a')).toBeUndefined();
    });

    test('a board is stored encoded and handed back as the array', async () => {
        const board = [[{ isMine: true, isOpen: false, isFlagged: false, nearbyMines: 0 }]];
        await roomRepo.setBoard('r1', board);
        expect(client.hSet).toHaveBeenCalledWith('room:r1', { board: encodeBoard(board) });

        client.hGet.mockResolvedValue(encodeBoard(board));
        expect(await roomRepo.getBoard('r1')).toEqual(board);
    });

    // Rooms outlive a deploy by up to a day, so a board written as JSON is still in play.
    test('getBoard still reads a board stored as JSON before the encoding', async () => {
        const board = [[{ isMine: false, isOpen: true, isFlagged: false, nearbyMines: 2 }]];
        client.hGet.mockResolvedValue(JSON.stringify(board));

        expect(await roomRepo.getBoard('r1')).toEqual(board);
    });

    test('getBoard returns null rather than throwing when unset', async () => {
        client.hGet.mockResolvedValue(undefined);

        expect(await roomRepo.getBoard('r1')).toBeNull();
    });

    /* One hSet: a win's flag in a separate write could land while the board's failed. */
    test('setBoard writes the fields that change with the board in the same hSet', async () => {
        const board = [[{ isMine: false, isOpen: true, isFlagged: false, nearbyMines: 0 }]];

        await roomRepo.setBoard('r1', board, { gameWon: 'true', endedAt: '5000' });

        expect(client.hSet).toHaveBeenCalledTimes(1);
        expect(client.hSet).toHaveBeenCalledWith('room:r1', {
            gameWon: 'true',
            endedAt: '5000',
            board: encodeBoard(board),
        });
    });

    test('create stores a co-op board encoded, in the creating write', async () => {
        const board = [[{ isMine: false, isOpen: false, isFlagged: false, nearbyMines: 0 }]];

        await roomRepo.create('r1', { mode: 'co-op' }, board);

        expect(client.hSet).toHaveBeenCalledTimes(1);
        expect(client.hSet).toHaveBeenCalledWith('room:r1', { mode: 'co-op', board: encodeBoard(board) });
    });

    test('PVP boards address the right per-player field', async () => {
        const board = [[{ isMine: false, isOpen: false, isFlagged: false, nearbyMines: 0 }]];

        await roomRepo.setPvpBoard('r1', 0, board);
        expect(client.hSet).toHaveBeenCalledWith('room:r1', { player1Board: encodeBoard(board) });

        await roomRepo.setPvpBoard('r1', 1, board, { player2Progress: '3' });
        expect(client.hSet).toHaveBeenCalledWith('room:r1', { player2Progress: '3', player2Board: encodeBoard(board) });
    });

    test('dealPvpBoards gives both racers and the reset copy one board, in one write', async () => {
        const board = [[{ isMine: false, isOpen: true, isFlagged: false, nearbyMines: 1 }]];
        const encoded = encodeBoard(board);

        await roomRepo.dealPvpBoards('r1', board, { pvpStarted: 'true' });

        expect(client.hSet).toHaveBeenCalledTimes(1);
        expect(client.hSet).toHaveBeenCalledWith('room:r1', {
            pvpStarted: 'true',
            player1Board: encoded,
            player2Board: encoded,
            sharedBoard: encoded,
        });
    });

    test('the From readers decode the board in a hash already in hand, old JSON included', () => {
        const board = [[{ isMine: true, isOpen: true, isFlagged: true, nearbyMines: 3 }]];
        const roomState = {
            board: encodeBoard(board),
            player1Board: '',
            player2Board: JSON.stringify(board),
            sharedBoard: encodeBoard(board),
        };

        expect(roomRepo.boardFrom(roomState)).toEqual(board);
        expect(roomRepo.pvpBoardFrom(roomState, 1)).toEqual(board);
        expect(roomRepo.sharedBoardFrom(roomState)).toEqual(board);
        // '' is a PVP board not dealt yet; no hash at all is a room that has gone.
        expect(roomRepo.pvpBoardFrom(roomState, 0)).toBeNull();
        expect(roomRepo.boardFrom({})).toBeNull();
        expect(roomRepo.boardFrom(undefined)).toBeNull();
    });

    test('touch restores the full room lifetime, cancelling a grace period', async () => {
        await roomRepo.touch('r1');

        expect(client.expire).toHaveBeenCalledWith('room:r1', 86400);
    });

    test('startGracePeriod shortens the room rather than deleting it', async () => {
        await roomRepo.startGracePeriod('r1');

        expect(client.expire).toHaveBeenCalledWith('room:r1', 600);
        expect(client.del).not.toHaveBeenCalled();
    });

    test('locks use SET NX with a 10s expiry', async () => {
        await roomRepo.acquireInitLock('r1', 'sock-1');
        expect(client.set).toHaveBeenCalledWith('init_lock:r1', 'sock-1', { NX: true, EX: 10 });

        await roomRepo.acquireWinnerLock('r1', 'sock-1');
        expect(client.set).toHaveBeenCalledWith('winner_lock:r1', 'sock-1', { NX: true, EX: 10 });

        await roomRepo.releaseWinnerLock('r1');
        expect(client.del).toHaveBeenCalledWith('winner_lock:r1');
    });
});

describe('withActionLock', () => {
    beforeEach(() => {
        client.set.mockResolvedValue('OK');
        client.eval.mockResolvedValue(1);
    });

    test('runs the move with the lock held and hands it back after', async () => {
        const order = [];
        client.set.mockImplementation(async () => { order.push('acquire'); return 'OK'; });
        client.eval.mockImplementation(async () => { order.push('release'); return 1; });

        const result = await roomRepo.withActionLock('r1', 'sock-1', async () => {
            order.push('move');
            return 'done';
        });

        expect(order).toEqual(['acquire', 'move', 'release']);
        expect(result).toBe('done');
        expect(client.set).toHaveBeenCalledWith('action_lock:r1', lockedBy('sock-1'), { NX: true, EX: 5 });
    });

    test('a contender waits for the lock instead of losing its move', async () => {
        // Taken twice, then free: one player clicking while another's move is in flight.
        client.set
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce('OK');
        const move = jest.fn(async () => 'ran');

        expect(await roomRepo.withActionLock('r1', 'sock-2', move)).toBe('ran');

        expect(move).toHaveBeenCalledTimes(1);
        expect(client.set).toHaveBeenCalledTimes(3);
    });

    /*
     * Every socket is in this process, so two players clicking at once queue
     * here in memory. Polling SET NX instead cost a Redis operation every few
     * milliseconds for as long as the first move took.
     */
    test('a contender in this process waits in memory, not by polling Redis', async () => {
        let release;
        const holding = new Promise((resolve) => { release = resolve; });
        const first = roomRepo.withActionLock('r1', 'sock-1', async () => await holding);
        const second = roomRepo.withActionLock('r1', 'sock-2', async () => 'second');

        for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
        expect(client.set).toHaveBeenCalledTimes(1);

        release();
        expect(await second).toBe('second');
        await first;
        expect(client.set).toHaveBeenCalledTimes(2);
    });

    test('a move that never settles holds the queue for one lease, not forever', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
        try {
            roomRepo.withActionLock('r1', 'sock-1', () => new Promise(() => {}));
            const second = roomRepo.withActionLock('r1', 'sock-2', async () => 'ran');

            await jest.advanceTimersByTimeAsync(5000);

            expect(await second).toBe('ran');
        } finally {
            jest.useRealTimers();
        }
    });

    test('releases the lock when the move throws, or the room wedges for a lease', async () => {
        await expect(
            roomRepo.withActionLock('r1', 'sock-1', async () => { throw new Error('boom'); })
        ).rejects.toThrow('boom');

        expect(releasedLock(client, 'action_lock:r1')).toBe(true);
    });

    test('does not release a lock it never held', async () => {
        // A caller that gave up waiting must not delete the real holder's key.
        jest.spyOn(Date, 'now')
            .mockReturnValueOnce(0)              // deadline is computed from this
            .mockReturnValue(Number.MAX_SAFE_INTEGER);
        client.set.mockResolvedValue(null);      // never free

        await expect(roomRepo.withActionLock('r1', 'sock-2', async () => 'ran anyway'))
            .rejects.toThrow(/never came free/);

        expect(client.eval).not.toHaveBeenCalled();
        Date.now.mockRestore();
    });

    /*
     * A move can outlive the short lease, and its release would then delete
     * the next holder's lock. The value is per acquisition, not per socket:
     * on a per-player PVP/daily lock the contention is one socket's own moves.
     */
    describe('releasing a lock the lease already took away', () => {
        test('holds a value unique to this acquisition, not just the owner', async () => {
            await roomRepo.withActionLock('r1', 'sock-1', async () => 'a');
            await roomRepo.withActionLock('r1', 'sock-1', async () => 'b');

            const [first, second] = client.set.mock.calls.map(([, value]) => value);
            expect(first).toContain('sock-1');
            expect(second).toContain('sock-1');
            expect(first).not.toBe(second);
        });

        test('the release is conditional on still holding it', async () => {
            await roomRepo.withActionLock('r1', 'sock-1', async () => 'done');

            const [script, options] = client.eval.mock.calls[0];
            expect(script).toContain('redis.call("get", KEYS[1])');
            expect(options.keys).toEqual(['action_lock:r1']);
            // The acquisition token, so a re-acquired key is left alone.
            expect(options.arguments[0]).toBe(client.set.mock.calls[0][1]);
        });
    });

    test('withPvpActionLock locks that player alone', async () => {
        await roomRepo.withPvpActionLock('r1', 1, 'sock-2', async () => 'ran');

        expect(client.set).toHaveBeenCalledWith('action_lock:r1:p1', lockedBy('sock-2'), { NX: true, EX: 5 });
        expect(releasedLock(client, 'action_lock:r1:p1')).toBe(true);
    });

    /*
     * Running unlocked is the racing write the lock exists to prevent: 203
     * concurrent daily opens once lost 62 cells. A refused move can be retried.
     */
    test('an exhausted wait refuses the move rather than running it unlocked', async () => {
        jest.spyOn(Date, 'now')
            .mockReturnValueOnce(0)
            .mockReturnValue(Number.MAX_SAFE_INTEGER);
        client.set.mockResolvedValue(null);
        const move = jest.fn(async () => 'ran');

        await expect(roomRepo.withActionLock('r1', 'sock-2', move))
            .rejects.toThrow(/never came free/);

        expect(move).not.toHaveBeenCalled();
        Date.now.mockRestore();
    });
});

describe('playerRepo', () => {
    test('reads and writes go to the player hash', async () => {
        client.hGetAll.mockResolvedValue({ name: 'Mike' });

        expect(await playerRepo.getState('sock-1')).toEqual({ name: 'Mike' });
        expect(client.hGetAll).toHaveBeenCalledWith('player:sock-1');
    });

    test('create seeds a zero score and starts the 24h expiry', async () => {
        await playerRepo.create('sock-1', { room: 'r1', name: 'Mike' });

        // avatar '' is the stored form of "anonymous".
        expect(client.hSet).toHaveBeenCalledWith('player:sock-1', { room: 'r1', name: 'Mike', avatar: '', score: '0', sessionId: '' });
        expect(client.expire).toHaveBeenCalledWith('player:sock-1', 86400);
    });

    test('create stores a signed-in player\'s avatar', async () => {
        await playerRepo.create('sock-1', { room: 'r1', name: 'Mike', avatar: 'fox' });

        expect(client.hSet).toHaveBeenCalledWith(
            'player:sock-1',
            expect.objectContaining({ avatar: 'fox' }),
        );
    });

    test('create records the session id when one is supplied', async () => {
        await playerRepo.create('sock-1', { room: 'r1', name: 'Mike', sessionId: 'sess-9' });

        expect(client.hSet).toHaveBeenCalledWith('player:sock-1', expect.objectContaining({ sessionId: 'sess-9' }));
    });

    test('scores are stored as strings and read back as numbers', async () => {
        await playerRepo.setScore('sock-1', 12);
        expect(client.hSet).toHaveBeenCalledWith('player:sock-1', { score: '12' });

        client.hGet.mockResolvedValue('12');
        expect(await playerRepo.getScore('sock-1')).toBe(12);
    });

    test.each([
        ['an unset score', undefined],
        ['an empty string', ''],
        ['a non-numeric value', 'abc'],
    ])('getScore reads 0 for %s', async (_label, raw) => {
        client.hGet.mockResolvedValue(raw);

        expect(await playerRepo.getScore('sock-1')).toBe(0);
    });
});
