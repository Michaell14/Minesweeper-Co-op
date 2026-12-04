/**
 * Global test setup. Almost every server module imports the `io` and Redis
 * singletons at module scope, so requiring anything under utils/ would open a
 * real Redis connection and leak its ping interval. A test that needs to
 * assert on these declares its own jest.mock (see tests/gameUtils.test.js).
 */

jest.mock('../../utils/initializeRedisClient', () => {
    const client = {
        hGet: jest.fn(),
        /*
         * Answers from whatever the test made hGetAll hold, so a narrow read
         * (`roomRepo.getFields`) sees the same canned room as a full one.
         * Without it every such read came back empty and a test seeding the
         * room through hGetAll silently stopped describing what the code saw.
         * A test about WHICH command ran mocks this outright.
         */
        hmGet: jest.fn(async (key, fields) => {
            const hash = (await client.hGetAll(key)) || {};
            return fields.map((field) => (hash[field] === undefined ? null : hash[field]));
        }),
        hGetAll: jest.fn(),
        hSet: jest.fn(),
        hIncrBy: jest.fn(),
        hDel: jest.fn(),
        exists: jest.fn(),
        del: jest.fn(),
        // The one-shot locks (init, winner, daily start) are SET NX; a bare
        // jest.fn() reports every one as LOST. 'OK' is the ordinary case.
        set: jest.fn(async () => 'OK'),
        expire: jest.fn(),
        ping: jest.fn(),
        zAdd: jest.fn(),
        zRangeWithScores: jest.fn(),
        zRank: jest.fn(),
        zCard: jest.fn(),
    };
    return { redisClient: Promise.resolve(client) };
});

/*
 * The real lock, reporting each turn to tests/setup/lockAssertions.js. It is an
 * in-process queue and touches no Redis, so this is the only place a test can
 * see which key a move locked and when it gave it back.
 */
jest.mock('../../data/locks', () => {
    const actual = jest.requireActual('../../data/locks');
    const { lockTaken, lockReleased } = require('./lockAssertions');
    return {
        ...actual,
        withLock: (key, owner, fn) => actual.withLock(key, owner, async () => {
            lockTaken(key, owner);
            try {
                return await fn();
            } finally {
                lockReleased(key, owner);
            }
        }),
    };
});

jest.mock('../../utils/initializeClient', () => ({
    app: { use: jest.fn(), get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
    // `sockets.sockets` is socket.io's live connection map, which matchmaking
    // reads; an empty map is the honest default.
    io: { to: jest.fn(() => ({ emit: jest.fn() })), use: jest.fn(), sockets: { sockets: new Map() } },
    server: { listen: jest.fn() },
}));

/*
 * Postgres is OPTIONAL in production (no DATABASE_URL means account features
 * are off), so it is the right default here: a best-effort stats write sees
 * the same "not configured" failure. Postgres-backed repo tests declare a
 * per-file mock with canned rows.
 */
jest.mock('../../utils/initializePgClient', () => ({
    pgPool: null,
    isDbEnabled: () => false,
    query: jest.fn(async () => {
        throw new Error('Postgres is not configured (DATABASE_URL is unset)');
    }),
}));
