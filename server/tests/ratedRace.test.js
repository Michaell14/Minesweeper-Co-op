/** A rated race moves two ratings once, whichever paths try to settle it. */

jest.mock('../utils/initializeClient', () => ({ io: { to: jest.fn(() => ({ emit: jest.fn() })), sockets: { sockets: new Map() } }, server: {} }));
const { createFakeRedis } = require('./setup/fakeRedis');
const mockRedis = createFakeRedis();
jest.mock('../utils/initializeRedisClient', () => ({ redisClient: Promise.resolve(mockRedis) }));

const mockRun = jest.fn();
jest.mock('../utils/initializePgClient', () => ({
    isDbEnabled: () => true, query: jest.fn(),
    pgPool: { connect: async () => ({ query: mockRun, release: jest.fn() }) },
}));

const roomRepo = require('../data/roomRepo');
const ratingsRepo = require('../data/ratingsRepo');
const { settleRated } = require('../utils/ratedRace');

afterEach(() => jest.restoreAllMocks());

test('a forfeit landing on the winning move rates the race once', async () => {
    const recordRace = jest.spyOn(ratingsRepo, 'recordRace').mockResolvedValue(null);
    await roomRepo.setFields('RACE', { ratedPlayer1: 'u1', ratedPlayer2: 'u2' });
    await Promise.all([settleRated('RACE', 1), settleRated('RACE', 1)]);
    await settleRated('RACE', 1);
    expect(recordRace.mock.calls).toEqual([['u2', 'u1']]);
});

test('an unrated race moves nothing', async () => {
    const recordRace = jest.spyOn(ratingsRepo, 'recordRace').mockResolvedValue(null);
    await roomRepo.setFields('PLAIN', { ratedPlayer1: '', ratedPlayer2: '' });
    await settleRated('PLAIN', 0);
    expect(recordRace).not.toHaveBeenCalled();
});

test('first ratings are inserted in id order whoever won, so opposite results cannot deadlock', async () => {
    mockRun.mockImplementation(async (sql) => ({
        rows: /FOR UPDATE/.test(sql) ? [{ user_id: 'a', rating: 1200 }, { user_id: 'b', rating: 1200 }] : [{ races: 0 }],
    }));
    const inserted = async (winner, loser) => {
        mockRun.mockClear();
        await ratingsRepo.recordRace(winner, loser);
        return mockRun.mock.calls.filter(([sql]) => /INSERT INTO user_ratings/.test(sql)).map(([, [id]]) => id);
    };
    expect(await inserted('a', 'b')).toEqual(['a', 'b']);
    expect(await inserted('b', 'a')).toEqual(['a', 'b']);
});
