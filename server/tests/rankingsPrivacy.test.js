/** Going private takes effect at once, even against a ranking already being read. */

jest.mock('../utils/initializePgClient', () => ({ pgPool: {}, isDbEnabled: () => true, query: jest.fn() }));
jest.mock('../controllers/profileController', () => ({ requireUser: (req, res, next) => next() }));
jest.mock('../data/clearsRepo', () => ({ ranking: jest.fn(), bestsOf: jest.fn() }));
jest.mock('../data/userRepo', () => ({ setVisibility: jest.fn(async () => ({ isPublic: false, publicId: null })) }));

const clearsRepo = require('../data/clearsRepo');
const { registerRankingsRoutes, clearRankingsCache } = require('../controllers/rankingsController');

const routes = {};
const add = (method) => (path, ...handlers) => { routes[`${method} ${path}`] = handlers.at(-1); };
registerRankingsRoutes({ get: add('GET'), put: add('PUT') });
const call = async (route, req) => {
    const res = { json: jest.fn(), status: jest.fn(() => res) };
    await routes[route]({ params: {}, query: {}, ...req }, res);
    return res.json.mock.calls[0][0];
};
const ranking = () => call('GET /api/rankings/:board', { params: { board: 'beginner' } });

beforeEach(() => { clearRankingsCache(); clearsRepo.ranking.mockReset(); });

test('a ranking is read once and then served from the cache', async () => {
    clearsRepo.ranking.mockResolvedValue([{ name: 'Ada' }]);
    await ranking();
    expect(await ranking()).toEqual({ entries: [{ name: 'Ada' }] });
    expect(clearsRepo.ranking).toHaveBeenCalledTimes(1);
});

test('a read started before someone went private is not cached', async () => {
    let finish;
    clearsRepo.ranking.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const slow = ranking();
    await call('PUT /api/me/visibility', { user: { id: 'u1' }, body: { isPublic: false } });
    finish([{ name: 'Ada' }]);
    await slow;

    clearsRepo.ranking.mockResolvedValue([]);
    expect(await ranking()).toEqual({ entries: [] });
});
