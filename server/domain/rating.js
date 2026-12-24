/** Elo for ranked races. Pure. */

const START_RATING = 1200;
const RATING_FLOOR = 100;
const K = 32;

/** What the winner takes from the loser; at least 1, so a win is never worth nothing. */
const ratingChange = (winner, loser) => {
    const expected = 1 / (1 + 10 ** ((loser - winner) / 400));
    return Math.max(1, Math.round(K * (1 - expected)));
};

module.exports = { START_RATING, RATING_FLOOR, ratingChange };
