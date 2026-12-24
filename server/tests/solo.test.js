/** Solo play: the first click opens a real one-player room and plays that cell. */

const mockEmit = jest.fn();
jest.mock('../utils/initializeClient', () => ({ io: { to: jest.fn(() => ({ emit: mockEmit })), sockets: { sockets: new Map() } }, server: {} }));

const { createFakeRedis } = require('./setup/fakeRedis');
const mockRedis = createFakeRedis();
jest.mock('../utils/initializeRedisClient', () => ({ redisClient: Promise.resolve(mockRedis) }));

const { startSolo } = require('../controllers/soloController');
const { openCell } = require('../game');
const roomRepo = require('../data/roomRepo');
const { decodeBoard } = require('../domain/boardCodec');
const { cancelQueuedStatsUpdates } = require('../utils/playerUtils');

const EXPERT = { numRows: 16, numCols: 30, numMines: 99, row: 3, col: 27 };

let sockets = 0;
const makeSocket = (user = null) => ({
    id: `sock-${++sockets}`, data: { user }, handshake: { auth: {} }, emit: jest.fn(), join: jest.fn(), leave: jest.fn(),
});
const roomOf = (socket) => socket.emit.mock.calls.find(([event]) => event === 'joinRoomSuccess')?.[1].room;

beforeEach(() => mockEmit.mockClear());
afterEach(cancelQueuedStatsUpdates);

test('creates a sudden-death room and opens the clicked cell', async () => {
    const socket = makeSocket();
    await startSolo({ socket, ...EXPERT });

    const room = roomOf(socket);
    expect(room).toMatch(/^SOLO-/);
    const stored = mockRedis.read(`room:${room}`);
    expect(stored).toMatchObject({ mode: 'co-op', relaxed: 'false', initialized: 'true', numCols: '30', numMines: '99' });
    expect(decodeBoard(stored.board)[3][27]).toMatchObject({ isOpen: true, isMine: false });
    expect(JSON.parse(stored.players)).toEqual([socket.id]);
    expect(mockRedis.read(`player:${socket.id}`).name).toBe('Guest');
});

test('plays as the account when signed in', async () => {
    const socket = makeSocket({ id: 'u1', displayName: 'Miguel' });
    await startSolo({ socket, ...EXPERT, name: 'someone else' });
    expect(mockRedis.read(`player:${socket.id}`).name).toBe('Miguel');
});

test('a double click opens one room', async () => {
    const socket = makeSocket();
    await Promise.all([startSolo({ socket, ...EXPERT }), startSolo({ socket, ...EXPERT })]);
    expect(socket.emit.mock.calls.filter(([event]) => event === 'joinRoomSuccess')).toHaveLength(1);
});

test.each([
    ['a board over the cell cap', { numRows: 32, numCols: 30 }],
    ['a cell off the board', { row: 16 }],
    ['fractional dimensions', { numRows: 16.5 }],
    ['a missing cell', { row: undefined }],
])('refuses %s', async (_label, change) => {
    const socket = makeSocket();
    await startSolo({ socket, ...EXPERT, ...change });
    expect(socket.emit).toHaveBeenCalledWith('soloError');
    expect(roomOf(socket)).toBeUndefined();
});

test('a failure part-way leaves nothing behind, so the next click works', async () => {
    const socket = makeSocket();
    socket.join.mockImplementationOnce(() => { throw new Error('boom'); });
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    await startSolo({ socket, ...EXPERT });
    quiet.mockRestore();
    expect(socket.emit).toHaveBeenCalledWith('soloError');

    await startSolo({ socket, ...EXPERT });
    expect(roomOf(socket)).toMatch(/^SOLO-/);
});

test('a first move that fails leaves the player in a room they can play', async () => {
    const socket = makeSocket();
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    const failing = jest.spyOn(roomRepo, 'setBoard').mockRejectedValueOnce(new Error('redis blip'));
    await startSolo({ socket, ...EXPERT });
    expect(failing).toHaveBeenCalled();
    quiet.mockRestore();

    const room = roomOf(socket);
    expect(socket.emit).not.toHaveBeenCalledWith('soloError');
    expect(socket.leave).not.toHaveBeenCalled();
    expect(mockRedis.read(`player:${socket.id}`).name).toBe('Guest');
    await openCell(3, 27, room, socket.id, 'co-op');
    expect(decodeBoard(mockRedis.read(`room:${room}`).board)[3][27].isOpen).toBe(true);
});
