/** How hard a board was and how cleanly it was played. Pure. */

const { getAdjacentCells } = require('./board');

/**
 * 3BV: the fewest left clicks that clear the board. One per connected opening,
 * one per numbered cell no opening uncovers. `solved` counts the part done, so
 * a lost game still has a speed.
 */
const threeBVOf = (board) => {
    const seen = board.map((row) => row.map(() => false));
    let total = 0;
    let solved = 0;

    const isZero = (cell) => !cell.isMine && cell.nearbyMines === 0;

    board.forEach((row, r) => row.forEach((cell, c) => {
        if (!isZero(cell) || seen[r][c]) return;
        total++;
        let opened = false;
        const stack = [[r, c]];
        seen[r][c] = true;
        while (stack.length > 0) {
            const [y, x] = stack.pop();
            if (board[y][x].isOpen) opened = true;
            for (const next of getAdjacentCells(y, x, board)) {
                if (seen[next.row][next.col]) continue;
                seen[next.row][next.col] = true;
                if (isZero(next)) stack.push([next.row, next.col]);
            }
        }
        if (opened) solved++;
    }));

    board.forEach((row, r) => row.forEach((cell, c) => {
        if (cell.isMine || seen[r][c]) return;
        total++;
        if (cell.isOpen) solved++;
    }));

    return { total, solved };
};

/** Faster than this is a bug or a script: the fastest humans sustain well under 10 a second. */
const MAX_3BV_PER_SECOND = 12;

const isPlausible = ({ threeBV, durationMs }) =>
    durationMs >= 500 && threeBV / (durationMs / 1000) <= MAX_3BV_PER_SECOND;

module.exports = { threeBVOf, isPlausible, MAX_3BV_PER_SECOND };
