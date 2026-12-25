/** Public reads: replays, rankings, the ladder and opted-in profiles. Plus the opt-in itself. */

const { requireUser } = require('./profileController');
const { isDbEnabled } = require('../utils/initializePgClient');
const clearsRepo = require('../data/clearsRepo');
const ratingsRepo = require('../data/ratingsRepo');
const replaysRepo = require('../data/replaysRepo');
const statsRepo = require('../data/statsRepo');
const userRepo = require('../data/userRepo');
const { weekOf } = require('../domain/week');
const { isValidPublicId } = require('../validation');
const { CLASSIC_BOARDS } = require('../../shared/boardConfig');

/** Rankings are the same for everyone, so a busy page costs one query per table per half minute. */
const CACHE_MS = 30_000;
const cache = new Map();
/** Moves on every clear, so a read already under way cannot put back what the clear removed. */
let generation = 0;
const clearCache = () => {
    generation++;
    cache.clear();
};

const cached = async (key, load) => {
    const hit = cache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.value;
    const startedIn = generation;
    const value = await load();
    if (startedIn === generation) cache.set(key, { value, expiresAt: Date.now() + CACHE_MS });
    return value;
};

/** Express 4 does not catch a rejected handler, so every route goes through this. */
const answer = (what, handler) => async (req, res) => {
    if (!isDbEnabled()) {
        res.status(503).json({ error: `${what} are not available on this server` });
        return;
    }
    try {
        await handler(req, res);
    } catch (error) {
        console.error(`Postgres error reading ${what}:`, error.message);
        res.status(503).json({ error: `${what} are temporarily unavailable` });
    }
};

const notFound = (res) => res.status(404).json({ error: 'Not found' });

const registerRankingsRoutes = (app) => {
    app.get('/api/rankings/:board', answer('Rankings', async (req, res) => {
        const { board } = req.params;
        if (!CLASSIC_BOARDS.some((b) => b.id === board)) return notFound(res);
        const week = req.query.window === 'week' ? weekOf(Date.now()) : null;
        res.json({ entries: await cached(`${board}:${week}`, () => clearsRepo.ranking(board, week)) });
    }));

    app.get('/api/ladder', answer('Rankings', async (req, res) => {
        res.json({ entries: await cached('ladder', ratingsRepo.ladder) });
    }));

    app.get('/api/replays/:id', answer('Replays', async (req, res) => {
        const replay = isValidPublicId(req.params.id) ? await replaysRepo.get(req.params.id) : null;
        if (!replay) return notFound(res);
        res.json({ replay });
    }));

    app.get('/api/players/:publicId', answer('Profiles', async (req, res) => {
        const user = isValidPublicId(req.params.publicId) ? await userRepo.findPublic(req.params.publicId) : null;
        // A private profile answers exactly like one that never existed.
        if (!user) return notFound(res);
        const [bests, rating, profile] = await Promise.all([
            clearsRepo.bestsOf(user.id), ratingsRepo.ratingOf(user.id), statsRepo.getProfile(user.id),
        ]);
        const { stats, achievements } = profile;
        res.json({
            player: {
                name: user.displayName,
                avatar: user.avatar,
                bests,
                rating,
                stats: {
                    coopGames: stats.coopGames, coopWins: stats.coopWins,
                    pvpGames: stats.pvpGames, pvpWins: stats.pvpWins,
                    dailyGames: stats.dailyGames, dailyWins: stats.dailyWins,
                },
                achievements: achievements.map((a) => a.id),
            },
        });
    }));

    app.get('/api/me/visibility', requireUser, answer('Profiles', async (req, res) => {
        res.json(await userRepo.getVisibility(req.user.id));
    }));

    app.put('/api/me/visibility', requireUser, answer('Profiles', async (req, res) => {
        const isPublic = req.body?.isPublic;
        if (typeof isPublic !== 'boolean') {
            res.status(400).json({ error: 'Invalid visibility' });
            return;
        }
        const visibility = await userRepo.setVisibility(req.user.id, isPublic);
        if (!visibility) return notFound(res);
        // Going private takes effect now, not when the cache expires.
        clearCache();
        res.json(visibility);
    }));
};

module.exports = { registerRankingsRoutes, clearRankingsCache: clearCache };
