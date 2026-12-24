/** Saved games, as the mines and the moves. Nothing outside server/data writes SQL against them. */

const { query } = require('../utils/initializePgClient');
const { newPublicId } = require('../domain/publicId');

/** How long a shared replay lasts unless it is someone's ranked time. */
const REPLAY_DAYS = 90;

/** Inserts on `run` (the pool's `query`, or a transaction's). Returns the new id. */
const insert = async (run, meta, data) => {
    const id = newPublicId();
    await run(
        `INSERT INTO replays (id, user_id, player_name, rows, cols, mines, won, duration_ms,
             three_bv, solved_three_bv, clicks, players, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [id, meta.userId, meta.playerName, meta.rows, meta.cols, meta.mines, meta.won, meta.durationMs,
            meta.threeBV, meta.solvedThreeBV, meta.clicks, meta.players, JSON.stringify(data)],
    );
    return id;
};

const create = async (meta, data) => {
    // Swept on write: old links go when new ones are made, with no job to run.
    await query(
        `DELETE FROM replays WHERE created_at < now() - make_interval(days => $1)
         AND NOT EXISTS (SELECT 1 FROM solo_clears WHERE replay_id = replays.id)`,
        [REPLAY_DAYS],
    );
    return insert(query, meta, data);
};

/** A shared link must survive its owner beating the time it shows. False when the replay is already gone. */
const markShared = async (id) =>
    (await query('UPDATE replays SET shared = true WHERE id = $1', [id])).rowCount > 0;

/** A replay nobody shared was saved for the rankings, so it is only as public as its owner. */
const get = async (id) => {
    const { rows } = await query(
        `SELECT * FROM replays r WHERE r.id = $1
         AND (r.shared OR EXISTS (SELECT 1 FROM users u WHERE u.id = r.user_id AND u.is_public))`,
        [id],
    );
    const row = rows[0];
    if (!row) return null;
    return {
        id: row.id,
        playerName: row.player_name,
        rows: row.rows,
        cols: row.cols,
        won: row.won,
        durationMs: row.duration_ms,
        threeBV: row.three_bv,
        solvedThreeBV: row.solved_three_bv,
        clicks: row.clicks,
        players: row.players,
        createdAt: row.created_at,
        ...JSON.parse(row.data),
    };
};

module.exports = { insert, create, markShared, get, REPLAY_DAYS };
