const { threeBVOf, isPlausible } = require('../domain/runMetrics');
const { weekOf } = require('../domain/week');
const { ratingChange } = require('../domain/rating');

/** Builds a board from '*' mines; `open` marks every safe cell open. */
const boardFrom = (art, open = true) => {
    const mine = (r, c) => art[r]?.[c] === '*';
    return art.map((row, r) => [...row].map((ch, c) => {
        let nearbyMines = 0;
        for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if ((y || x) && mine(r + y, c + x)) nearbyMines++;
        return { isMine: ch === '*', isOpen: open && ch !== '*', isFlagged: false, nearbyMines };
    }));
};

describe('3BV', () => {
    test('one opening that uncovers everything is one click', () => {
        expect(threeBVOf(boardFrom(['....', '....', '...*']))).toEqual({ total: 1, solved: 1 });
    });

    test('numbers no opening touches cost a click each', () => {
        // No zeros at all: 8 numbered cells around one mine.
        expect(threeBVOf(boardFrom(['...', '.*.', '...'])).total).toBe(8);
    });

    test('two separate openings count separately', () => {
        // Columns 0-1 and 5-6 are openings; the middle column is all mines.
        expect(threeBVOf(boardFrom(['...*...', '...*...', '...*...'])).total).toBe(2);
    });

    test('an unfinished board counts only what was solved', () => {
        const board = boardFrom(['...', '.*.', '...'], false);
        board[0][0].isOpen = true;
        expect(threeBVOf(board)).toEqual({ total: 8, solved: 1 });
    });
});

test('a script-speed clear is not plausible', () => {
    expect(isPlausible({ threeBV: 170, durationMs: 60_000 })).toBe(true);
    expect(isPlausible({ threeBV: 170, durationMs: 5_000 })).toBe(false);
    expect(isPlausible({ threeBV: 1, durationMs: 100 })).toBe(false);
});

test('a week starts on Monday, UTC', () => {
    expect(weekOf(Date.UTC(2026, 11, 21, 0, 0))).toBe('2026-12-21');
    expect(weekOf(Date.UTC(2026, 11, 27, 23, 59))).toBe('2026-12-21');
    expect(weekOf(Date.UTC(2026, 11, 28))).toBe('2026-12-28');
});

test('an upset moves ratings more than an expected win', () => {
    expect(ratingChange(1200, 1200)).toBe(16);
    expect(ratingChange(1000, 1400)).toBeGreaterThan(ratingChange(1400, 1000));
    expect(ratingChange(3000, 100)).toBe(1);
});
