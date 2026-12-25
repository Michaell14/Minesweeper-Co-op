/** What a finished run is worth: the numbers, the replay, and who may be ranked for it. */

const mockEmit = jest.fn();
const mockSockets = new Map();
jest.mock('../utils/initializeClient', () => ({
    io: { to: jest.fn(() => ({ emit: mockEmit })), sockets: { sockets: mockSockets } }, server: {},
}));
const { createFakeRedis } = require('./setup/fakeRedis');
const mockRedis = createFakeRedis();
jest.mock('../utils/initializeRedisClient', () => ({ redisClient: Promise.resolve(mockRedis) }));
jest.mock('../utils/initializePgClient', () => ({ pgPool: null, isDbEnabled: () => true, query: jest.fn() }));
jest.mock('../data/clearsRepo', () => ({ recordClear: jest.fn(async () => 'replay-id-01') }));
jest.mock('../data/replaysRepo', () => ({ create: jest.fn(async () => 'replay-id-02'), markShared: jest.fn(async () => true) }));
jest.mock('../data/statsRepo', () => ({ recordResult: jest.fn(async () => []) }));

const clearsRepo = require('../data/clearsRepo');
const replaysRepo = require('../data/replaysRepo');
const runLog = require('../utils/runLog');
const { shareRun } = require('../utils/runRecorder');
const { startSolo } = require('../controllers/soloController');
const { addPlayerToRoom, cancelQueuedStatsUpdates } = require('../utils/playerUtils');
const { openCell, toggleFlag } = require('../game');
const { decodeBoard } = require('../domain/boardCodec');
const roomRepo = require('../data/roomRepo');
const { localWaiters } = require('../data/locks');

const USER = { id: 'u1', displayName: 'Ada' };
let n = 0;
let now;

const start = async (user = USER, auth = {}) => {
    const socket = {
        id: `s${++n}`, data: { user }, handshake: { auth }, emit: jest.fn(), join: jest.fn(),
    };
    mockSockets.set(socket.id, socket);
    await startSolo({ socket, numRows: 9, numCols: 9, numMines: 10, row: 4, col: 4 });
    const room = socket.emit.mock.calls.find(([e]) => e === 'joinRoomSuccess')[1].room;
    return { socket, room };
};

const cells = (room) => decodeBoard(mockRedis.read(`room:${room}`).board)
    .flatMap((row, r) => row.map((cell, c) => ({ ...cell, r, c })));

const clearBoard = async (room, socketId) => {
    now += 60_000;
    for (const { r, c, isMine } of cells(room)) if (!isMine) await openCell(r, c, room, socketId);
};
const statsSent = () => mockEmit.mock.calls.filter(([e]) => e === 'runStats').map(([, p]) => p);
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
    now = 1_800_000_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.clearAllMocks();
    runLog.clear();
    mockSockets.clear();
});
afterEach(() => { cancelQueuedStatsUpdates(); jest.restoreAllMocks(); });

test('a signed-in solo clear is ranked, with every safe cell in its replay once', async () => {
    const { socket, room } = await start();
    await toggleFlag(...Object.values(cells(room).find((c) => c.isMine)).slice(-2), room, socket.id);
    await clearBoard(room, socket.id);
    await settle();

    const [stats] = statsSent();
    expect(stats).toMatchObject({ durationMs: 60_000, canShare: true });
    expect(stats.solvedThreeBV).toBe(stats.threeBV);
    expect(stats.clicks).toBeGreaterThanOrEqual(stats.threeBV);

    const [user, board, result, data] = clearsRepo.recordClear.mock.calls[0];
    expect([user.id, board, result.won]).toEqual(['u1', 'beginner', true]);
    const opened = data.moves.flatMap(([, , , cellsOpened]) => cellsOpened);
    expect(opened).toHaveLength(71);
    expect(new Set([...opened, ...data.mines]).size).toBe(81);
});

test('a guest clear is not ranked but can be shared, once', async () => {
    const { socket, room } = await start(null);
    await clearBoard(room, socket.id);
    await settle();
    expect(clearsRepo.recordClear).not.toHaveBeenCalled();

    expect(await shareRun(room, { user: null, name: 'Guest' })).toBe('replay-id-02');
    expect(await shareRun(room, { user: null, name: 'Guest' })).toBe('replay-id-02');
    expect(replaysRepo.create).toHaveBeenCalledTimes(1);
});

test('a ranked replay replaced since is saved again, not shared as a dead link', async () => {
    const { socket, room } = await start();
    await clearBoard(room, socket.id);
    await settle();
    replaysRepo.markShared.mockResolvedValueOnce(false);
    expect(await shareRun(room, { user: USER, name: 'Ada' })).toBe('replay-id-02');
    expect(replaysRepo.markShared.mock.calls).toEqual([['replay-id-01'], ['replay-id-02']]);
});

test('company of any kind takes a clear out of the rankings', async () => {
    const { socket, room } = await start();
    await addPlayerToRoom(room, 'watcher', 'Bob');
    await clearBoard(room, socket.id);
    await settle();
    expect(statsSent()).toHaveLength(1);
    expect(clearsRepo.recordClear).not.toHaveBeenCalled();
});

/** Runs `join` while the next move holds the room's lock, after it has read the room. */
const duringNextMove = (join) => {
    const setBoard = roomRepo.setBoard;
    let joining;
    jest.spyOn(roomRepo, 'setBoard').mockImplementationOnce(async (room, ...rest) => {
        joining = join(room);
        while (localWaiters() === 0) await new Promise((resolve) => setImmediate(resolve));
        return setBoard(room, ...rest);
    });
    return () => joining;
};

test('someone joining during the first move still takes the clear out of the rankings', async () => {
    const joined = duringNextMove((room) => addPlayerToRoom(room, 'watcher', 'Bob'));
    const { socket, room } = await start();
    await joined();
    await clearBoard(room, socket.id);
    await settle();
    expect(statsSent()).toHaveLength(1);
    expect(clearsRepo.recordClear).not.toHaveBeenCalled();
});

test('someone joining during the winning move takes the clear out of the rankings', async () => {
    const { socket, room } = await start();
    now += 60_000;
    // Flagged until the end, so no cascade opens it early.
    const last = cells(room).find((c) => !c.isMine && !c.isOpen);
    await toggleFlag(last.r, last.c, room, socket.id);
    for (const { r, c, isMine } of cells(room)) if (!isMine) await openCell(r, c, room, socket.id);
    await toggleFlag(last.r, last.c, room, socket.id);
    const joined = duringNextMove(() => addPlayerToRoom(room, 'watcher', 'Bob'));
    await openCell(last.r, last.c, room, socket.id);
    await joined();
    await settle();
    expect(statsSent()).toHaveLength(1);
    expect(clearsRepo.recordClear).not.toHaveBeenCalled();
});

test('a reconnect during the first move is still one player', async () => {
    const back = { id: 'back', data: { user: USER } };
    const rejoined = duringNextMove((room) => {
        mockSockets.clear();
        mockSockets.set(back.id, back);
        return addPlayerToRoom(room, back.id, 'Ada', 'session-reload-1');
    });
    const { room } = await start(USER, { sessionId: 'session-reload-1' });
    await rejoined();
    await clearBoard(room, back.id);
    await settle();
    expect(clearsRepo.recordClear).toHaveBeenCalledTimes(1);
});

test('a share request for a game that has been replaced is refused', async () => {
    const { socket, room } = await start(null);
    await clearBoard(room, socket.id);
    const [{ runId }] = statsSent();
    expect(await shareRun(room, { user: null, name: 'Guest', runId: runId - 1 })).toBeNull();
    expect(replaysRepo.create).not.toHaveBeenCalled();
    expect(await shareRun(room, { user: null, name: 'Guest', runId })).toBe('replay-id-02');
});

test('a loss reports how much was solved, and its replay ends on the mine', async () => {
    const { socket, room } = await start();
    const mine = cells(room).find((c) => c.isMine);
    await openCell(mine.r, mine.c, room, socket.id);
    const [stats] = statsSent();
    expect(stats.solvedThreeBV).toBeLessThan(stats.threeBV);
    const { moves } = runLog.replayDataOf(runLog.finished(room));
    expect(moves.at(-1)[3]).toEqual([mine.r * 9 + mine.c]);
    expect(clearsRepo.recordClear).not.toHaveBeenCalled();
});

test('a losing move is logged at the moment the game ended, not after the writes', async () => {
    const { socket, room } = await start();
    const mine = cells(room).find((c) => c.isMine);
    Date.now.mockImplementation(() => (now += 5));
    await openCell(mine.r, mine.c, room, socket.id);
    const run = runLog.finished(room);
    expect(runLog.replayDataOf(run).moves.at(-1)[0]).toBe(run.result.durationMs);
});

test('a game still in play has nothing to share', async () => {
    const { room } = await start();
    expect(await shareRun(room, { user: USER, name: 'Ada' })).toBeNull();
});

test('a script-speed clear is not ranked', async () => {
    const { socket, room } = await start();
    for (const { r, c, isMine } of cells(room)) if (!isMine) await openCell(r, c, room, socket.id);
    await settle();
    expect(clearsRepo.recordClear).not.toHaveBeenCalled();
});
