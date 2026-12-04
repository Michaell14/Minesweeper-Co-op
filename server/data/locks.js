/**
 * Lock mechanics shared by every repo. Takes a key STRING so nothing here
 * knows what is locked; `keys.js` owns the shapes, each repo wraps `withLock`
 * in a named helper (`roomRepo.withActionLock`, `dailyRepo.withAttemptLock`).
 * `withLock` is an in-process queue; the one-shot SET NX locks below (first
 * click generation, win claims, daily start) are rare and stay in Redis.
 */

const { redisClient } = require('../utils/initializeRedisClient');
const { LOCK_TTL_SECONDS, ACTION_LOCK_TTL_SECONDS } = require('./keys');

/** SET NX EX: truthy only for the winner. The TTL stops a crash wedging the key. */
const acquireLock = async (key, owner, ttlSeconds = LOCK_TTL_SECONDS) => {
    const client = await redisClient;
    return await client.set(key, owner, { NX: true, EX: ttlSeconds });
};

const releaseLock = async (key) => {
    const client = await redisClient;
    return await client.del(key);
};

/**
 * The tail of each key's queue. Every socket lives in this one process: there
 * is no socket.io Redis adapter, so a second process could not reach this
 * one's rooms anyway (`utils/sessionGuard.js` relies on the same fact). That
 * makes an in-memory queue a complete lock for `withLock`, and it costs Redis
 * nothing. It used to be a Redis SET NX lease, and the plan is metered in
 * operations per second: two commands per move, and a SET NX poll every few
 * milliseconds for each contender while it waited.
 *
 * What it gives up: two processes serving at once (a deploy overlapping the
 * old dyno for a moment) no longer exclude each other. If the server ever runs
 * more than one process, this must go back to Redis, alongside an adapter.
 */
const localTails = new Map();

/** How many callers are queued behind another's turn, for tests to watch. */
let localWaiting = 0;
const localWaiters = () => localWaiting;

/** How many keys hold a queue right now; none once every holder has given back. */
const queuedKeys = () => localTails.size;

/** A turn is given up after this even if its holder never settles. */
const TURN_LEASE_MS = ACTION_LOCK_TTL_SECONDS * 1000;

/**
 * Waits for earlier holders of `key`, then returns a release. The lease keeps
 * a hung holder from wedging the key forever: it costs the queue one lease,
 * as an expiring Redis lock used to.
 */
const takeTurn = async (key) => {
    const previous = localTails.get(key) || Promise.resolve();
    let release;
    const turn = new Promise((resolve) => { release = resolve; });
    const tail = previous.then(() => turn);
    localTails.set(key, tail);

    localWaiting++;
    try {
        await previous;
    } finally {
        localWaiting--;
    }
    let lease;
    const giveBack = () => {
        clearTimeout(lease);
        release();
        // Only if no one has queued since; a newer tail is theirs to clean up.
        if (localTails.get(key) === tail) localTails.delete(key);
    };
    // The same give-back, so a holder that never settles leaves nothing behind.
    lease = setTimeout(giveBack, TURN_LEASE_MS);
    lease.unref?.();

    return giveBack;
};

/**
 * Runs `fn` with the lock on `key` held, in arrival order.
 *
 * A board is one hash field, so overlapping moves silently erase each other's
 * reveals: 203 concurrent daily opens once lost 62 cells with no error.
 * Callers must read INSIDE `fn`; anything read before is stale. Contenders
 * wait rather than drop, since the move has to land. `owner` is not needed by
 * the queue; it stays in the signature so call sites say who is acting.
 *
 * NOT reentrant: a holder that asks for its own key waits on itself until its
 * lease runs out. Holding two different keys is fine (`pvpRematch` does) but
 * they must be taken in a consistent order.
 */
const withLock = async (key, owner, fn) => {
    const release = await takeTurn(key);
    try {
        return await fn();
    } finally {
        release();
    }
};

module.exports = { acquireLock, releaseLock, withLock, localWaiters, queuedKeys };
