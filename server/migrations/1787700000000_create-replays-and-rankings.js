/**
 * Replays, ranked solo clears, ratings, and the opt-in that makes any of it
 * visible. `is_public` defaults to FALSE: every existing account signed up to
 * a private profile. Everything cascades from users.
 */

exports.up = (pgm) => {
    pgm.addColumns('users', {
        is_public: { type: 'boolean', notNull: true, default: false },
        public_id: { type: 'text' },
    });
    pgm.addConstraint('users', 'users_public_id_key', { unique: ['public_id'] });

    const owner = (extra = {}) => ({ type: 'uuid', references: 'users', onDelete: 'CASCADE', ...extra });

    pgm.createTable('replays', {
        id: { type: 'text', primaryKey: true },
        user_id: owner(), // null for a guest's shared game
        player_name: { type: 'text', notNull: true },
        rows: { type: 'integer', notNull: true },
        cols: { type: 'integer', notNull: true },
        mines: { type: 'integer', notNull: true },
        won: { type: 'boolean', notNull: true },
        duration_ms: { type: 'integer', notNull: true },
        three_bv: { type: 'integer', notNull: true },
        solved_three_bv: { type: 'integer', notNull: true },
        clicks: { type: 'integer', notNull: true },
        players: { type: 'integer', notNull: true },
        shared: { type: 'boolean', notNull: true, default: false },
        data: { type: 'text', notNull: true },
        created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    });
    pgm.createIndex('replays', 'user_id');
    pgm.createIndex('replays', 'created_at');

    pgm.createTable('solo_clears', {
        user_id: owner({ notNull: true }),
        board: { type: 'text', notNull: true },
        week: { type: 'text', notNull: true }, // Monday, 'YYYY-MM-DD' UTC
        duration_ms: { type: 'integer', notNull: true },
        three_bv: { type: 'integer', notNull: true },
        clicks: { type: 'integer', notNull: true },
        replay_id: { type: 'text', references: 'replays', onDelete: 'SET NULL' },
        finished_at: { type: 'timestamptz', notNull: true },
    });
    pgm.addConstraint('solo_clears', 'solo_clears_pkey', { primaryKey: ['user_id', 'board', 'week'] });
    pgm.createIndex('solo_clears', ['board', 'week', 'duration_ms']);
    pgm.createIndex('solo_clears', 'replay_id');

    pgm.createTable('user_ratings', {
        user_id: owner({ primaryKey: true }),
        rating: { type: 'integer', notNull: true },
        games: { type: 'integer', notNull: true, default: 0 },
        wins: { type: 'integer', notNull: true, default: 0 },
        updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    });
    pgm.createIndex('user_ratings', 'rating');

    pgm.createTable('rated_races', {
        id: 'id',
        winner_id: owner({ notNull: true }),
        loser_id: owner({ notNull: true }),
        change: { type: 'integer', notNull: true },
        finished_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    });
    pgm.createIndex('rated_races', ['winner_id', 'loser_id', 'finished_at']);
    pgm.createIndex('rated_races', 'loser_id');
};

exports.down = (pgm) => {
    pgm.dropTable('rated_races');
    pgm.dropTable('user_ratings');
    pgm.dropTable('solo_clears');
    pgm.dropTable('replays');
    pgm.dropConstraint('users', 'users_public_id_key');
    pgm.dropColumns('users', ['is_public', 'public_id']);
};
