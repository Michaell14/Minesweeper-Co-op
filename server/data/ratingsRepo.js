/** Ranked 1v1 ratings and the races behind them. */

const { pgPool, query } = require('../utils/initializePgClient');
const { START_RATING, RATING_FLOOR, ratingChange } = require('../domain/rating');

/** Past this many races a day the same two players stop moving each other's rating. */
const MAX_PAIR_RACES_PER_DAY = 5;
const LADDER_SIZE = 100;

/** Applies one result. Null when the pair has hit its daily limit. */
const recordRace = async (winnerId, loserId) => {
    const client = await pgPool.connect();
    try {
        await client.query('BEGIN');
        // Inserted and locked in id order, so two results for the same pair cannot deadlock.
        for (const id of [winnerId, loserId].sort()) {
            await client.query(
                'INSERT INTO user_ratings (user_id, rating) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, START_RATING]);
        }
        const { rows } = await client.query(
            'SELECT user_id, rating FROM user_ratings WHERE user_id = ANY($1::uuid[]) ORDER BY user_id FOR UPDATE',
            [[winnerId, loserId]],
        );
        const recent = await client.query(
            `SELECT count(*)::int AS races FROM rated_races
             WHERE finished_at > now() - interval '1 day'
               AND ((winner_id = $1 AND loser_id = $2) OR (winner_id = $2 AND loser_id = $1))`,
            [winnerId, loserId],
        );
        if (recent.rows[0].races >= MAX_PAIR_RACES_PER_DAY) {
            await client.query('ROLLBACK');
            return null;
        }

        const before = Object.fromEntries(rows.map((row) => [row.user_id, row.rating]));
        const change = ratingChange(before[winnerId], before[loserId]);
        const winner = before[winnerId] + change;
        const loser = Math.max(RATING_FLOOR, before[loserId] - change);

        await client.query(
            'UPDATE user_ratings SET rating = $2, games = games + 1, wins = wins + 1, updated_at = now() WHERE user_id = $1',
            [winnerId, winner]);
        await client.query(
            'UPDATE user_ratings SET rating = $2, games = games + 1, updated_at = now() WHERE user_id = $1',
            [loserId, loser]);
        await client.query(
            'INSERT INTO rated_races (winner_id, loser_id, change) VALUES ($1, $2, $3)', [winnerId, loserId, change]);
        await client.query('COMMIT');
        return {
            winner: { rating: winner, change: winner - before[winnerId] },
            loser: { rating: loser, change: loser - before[loserId] },
        };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        client.release();
    }
};

const ladder = async () => {
    const { rows } = await query(
        `SELECT u.display_name, u.avatar, u.public_id, r.rating, r.games, r.wins
         FROM user_ratings r JOIN users u ON u.id = r.user_id
         WHERE u.is_public AND r.games > 0
         ORDER BY r.rating DESC, r.wins DESC, r.updated_at LIMIT $1`,
        [LADDER_SIZE],
    );
    return rows.map((row) => ({
        name: row.display_name, avatar: row.avatar, publicId: row.public_id,
        rating: row.rating, games: row.games, wins: row.wins,
    }));
};

const ratingOf = async (userId) => {
    const { rows } = await query('SELECT rating, games, wins FROM user_ratings WHERE user_id = $1', [userId]);
    return rows[0] ?? null;
};

module.exports = { recordRace, ladder, ratingOf, MAX_PAIR_RACES_PER_DAY };
