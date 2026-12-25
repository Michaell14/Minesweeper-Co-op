/** Playing a saved game back. Pure: the server stored every cell each move opened, so nothing is re-simulated. */

/** [ms since the start, 0 open | 1 chord | 2 flag, the cell clicked, the cells it opened]. */
export type ReplayMove = [number, number, number, number[]];

export interface Replay {
    id: string;
    playerName: string;
    rows: number;
    cols: number;
    won: boolean;
    durationMs: number;
    threeBV: number;
    solvedThreeBV: number;
    clicks: number;
    players: number;
    createdAt: string;
    mines: number[];
    moves: ReplayMove[];
}

const FLAG = 2;

/** Neighbouring mines for every cell, by index. */
export const nearbyMinesOf = ({ rows, cols, mines }: Pick<Replay, 'rows' | 'cols' | 'mines'>): number[] => {
    const nearby = new Array<number>(rows * cols).fill(0);
    for (const mine of mines) {
        const row = Math.floor(mine / cols);
        const col = mine % cols;
        for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
            for (let c = Math.max(0, col - 1); c <= Math.min(cols - 1, col + 1); c++) {
                if (r !== row || c !== col) nearby[r * cols + c]++;
            }
        }
    }
    return nearby;
};

export type ReplayCell = 'closed' | 'open' | 'flagged' | 'mine';

/** The board `ms` into the game. The end shows what the player saw: flags on a win, every mine on a loss. */
export const boardAt = (replay: Replay, ms: number): ReplayCell[] => {
    const mines = new Set(replay.mines);
    const cells = new Array<ReplayCell>(replay.rows * replay.cols).fill('closed');
    for (const [at, kind, cell, opened] of replay.moves) {
        if (at > ms) break;
        if (kind === FLAG) cells[cell] = cells[cell] === 'flagged' ? 'closed' : 'flagged';
        for (const index of opened) cells[index] = mines.has(index) ? 'mine' : 'open';
    }
    if (ms >= replay.durationMs) for (const mine of replay.mines) cells[mine] = replay.won ? 'flagged' : 'mine';
    return cells;
};
