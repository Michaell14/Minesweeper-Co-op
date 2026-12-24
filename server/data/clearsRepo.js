/**
 * Ranked solo clears: each account's fastest per classic board per week, so
 * the weekly table is a lookup and the all-time one is a minimum over weeks.
 * Server-measured only, unlike user_board_bests, which takes guest imports.
 */

const { pgPool, query } = require('../utils/initializePgClient');
const replaysRepo = require('./replaysRepo');
const { weekOf } = require('../domain/week');

const RANKING_SIZE = 100;

/** Keeps the clear if it is this week's best. Returns its replay id, or null when it was not. */
const recordClear = async (user, board, result, replayData, now = Date.now()) => {
    const client = await pgPool.connect();
    const run = (text, params) => client.query(text, params);
    try {
        await run('BEGIN');
        const replayId = await replaysRepo.insert(
            run, { userId: user.id, playerName: user.displayName, ...result }, replayData);
        const kept = await run(
            `INSERT INTO solo_clears (user_id, board, week, duration_ms, three_bv, clicks, replay_id, finished_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, to_timestamp($8 / 1000.0))
             ON CONFLICT (user_id, board, week) DO UPDATE SET
                 duration_ms = EXCLUDED.duration_ms,
                 three_bv = EXCLUDED.three_bv,
                 clicks = EXCLUDED.clicks,
                 replay_id = EXCLUDED.replay_id,
                 finished_at = EXCLUDED.finished_at
             WHERE EXCLUDED.duration_ms < solo_clears.duration_ms`,
            [user.id, board, weekOf(now), result.durationMs, result.threeBV, result.clicks, replayId, now],
        );
        if (kept.rowCount === 0) {
            await run('ROLLBACK');
            return null;
        }
        // The time it beat no longer needs its replay, unless someone has the link.
        await run(
            `DELETE FROM replays WHERE user_id = $1 AND NOT shared
             AND NOT EXISTS (SELECT 1 FROM solo_clears WHERE replay_id = replays.id)`,
            [user.id],
        );
        await run('COMMIT');
        return replayId;
    } catch (error) {
        await run('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        client.release();
    }
};

const rowToEntry = (row) => ({
    name: row.display_name,
    avatar: row.avatar,
    publicId: row.public_id,
    durationMs: row.duration_ms,
    threeBV: row.three_bv,
    clicks: row.clicks,
    replayId: row.replay_id,
    finishedAt: row.finished_at,
});

/** Fastest public players on a board. `week` null means all time. */
const ranking = async (board, week = null) => {
    const { rows } = await query(
        `SELECT * FROM (
             SELECT DISTINCT ON (c.user_id) c.*, u.display_name, u.avatar, u.public_id
             FROM solo_clears c JOIN users u ON u.id = c.user_id
             WHERE c.board = $1 AND ($2::text IS NULL OR c.week = $2) AND u.is_public
             ORDER BY c.user_id, c.duration_ms, c.finished_at
         ) best ORDER BY duration_ms, finished_at LIMIT $3`,
        [board, week, RANKING_SIZE],
    );
    return rows.map(rowToEntry);
};

/** One account's fastest clear of each classic board. */
const bestsOf = async (userId) => {
    const { rows } = await query(
        `SELECT DISTINCT ON (board) board, duration_ms, three_bv, clicks, replay_id, finished_at
         FROM solo_clears WHERE user_id = $1 ORDER BY board, duration_ms, finished_at`,
        [userId],
    );
    return rows.map((row) => ({
        board: row.board,
        durationMs: row.duration_ms,
        threeBV: row.three_bv,
        clicks: row.clicks,
        replayId: row.replay_id,
        finishedAt: row.finished_at,
    }));
};

module.exports = { recordClear, ranking, bestsOf, RANKING_SIZE };
