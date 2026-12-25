/** A Discord call's room: the first one in creates it, everyone else joins. */

const mockEmit = jest.fn();
jest.mock('../utils/initializeClient', () => ({ io: { to: jest.fn(() => ({ emit: mockEmit })), sockets: { sockets: new Map() } }, server: {} }));

const { createFakeRedis } = require('./setup/fakeRedis');
const mockRedis = createFakeRedis();
jest.mock('../utils/initializeRedisClient', () => ({ redisClient: Promise.resolve(mockRedis) }));

const { enter } = require('../routes/room');
const { cancelQueuedStatsUpdates } = require('../utils/playerUtils');

const { io } = require('../utils/initializeClient');
let sockets = 0;
const makeSocket = () => {
    const room = { emit: jest.fn() };
    return { id: `sock-${++sockets}`, data: {}, handshake: { auth: {} }, emit: jest.fn(), join: jest.fn(), leave: jest.fn(), to: () => room };
};
const go = (socket, payload) => enter({ socket, io, payload: { name: 'A', numRows: 9, numCols: 9, numMines: 10, ...payload } });
const errors = (socket) => socket.emit.mock.calls.filter(([event]) => /Error/.test(event));

afterEach(cancelQueuedStatsUpdates);

test('two people launching at once share one board', async () => {
    const [a, b] = [makeSocket(), makeSocket()];
    await Promise.all([go(a, { room: 'DISCORD-1' }), go(b, { room: 'DISCORD-1', numRows: 16, numCols: 16, numMines: 40 })]);

    const stored = mockRedis.read('room:DISCORD-1');
    expect(JSON.parse(stored.players).sort()).toEqual([a.id, b.id].sort());
    expect(stored).toMatchObject({ mode: 'co-op', relaxed: 'true' });
    for (const socket of [a, b]) {
        const joined = socket.emit.mock.calls.filter(([event]) => event === 'joinRoomSuccess');
        expect(joined).toHaveLength(1);
        // Both need the room's real board, or their mine counter is wrong.
        expect(joined[0][1]).toMatchObject({ numRows: Number(stored.numRows), numCols: Number(stored.numCols), numMines: Number(stored.numMines) });
        expect(errors(socket)).toEqual([]);
    }
});

test.each([
    ['no name', { name: '' }],
    ['a board over the cap', { numRows: 32, numCols: 30 }],
    ['no room', { room: '' }],
])('refuses %s', async (_label, change) => {
    const socket = makeSocket();
    await go(socket, { room: 'DISCORD-2', ...change });
    expect(errors(socket)).toHaveLength(1);
    expect(mockRedis.read('room:DISCORD-2')).toEqual({});
});
