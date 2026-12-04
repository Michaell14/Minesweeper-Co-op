/**
 * Watching `withLock`. It is an in-process queue (data/locks.js) and sends
 * Redis nothing, so a test cannot read a lock off the Redis mock. mockInfra
 * wraps the real `withLock` to call these two spies instead: `lockTaken` once
 * the holder has its turn, `lockReleased` once it gives it back, each with
 * (key, owner). Both are jest.fn, so `invocationCallOrder` compares them with
 * the Redis mock's own calls (a read made under the lock comes after the take).
 */

const lockTaken = jest.fn();
const lockReleased = jest.fn();

/** Whether `key` was taken, by `owner` when one is given. */
const tookLock = (key, owner) =>
    lockTaken.mock.calls.some(([k, o]) => k === key && (owner === undefined || o === owner));

/** Whether `key` was given back. */
const releasedLock = (key) => lockReleased.mock.calls.some(([k]) => k === key);

/** Every key taken, in the order the holders got their turn. */
const lockKeys = () => lockTaken.mock.calls.map(([key]) => key);

/** When `key` was first taken, as a jest invocation order. */
const takeOrder = (key) => lockTaken.mock.invocationCallOrder[lockKeys().indexOf(key)];

/**
 * How many times anything has reached for a lock: a turn taken, or a caller
 * queued behind another holder of the same key. A test holding a lock watches
 * this rise to know its contender is now blocked.
 */
const lockWaits = () => lockTaken.mock.calls.length + require('../../data/locks').localWaiters();

module.exports = { lockTaken, lockReleased, tookLock, releasedLock, lockKeys, takeOrder, lockWaits };
