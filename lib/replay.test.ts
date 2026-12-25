import { expect, test } from 'vitest';
import { boardAt, nearbyMinesOf, type Replay } from './replay';
import { efficiencyOf, formatRunTime, speedOf } from './runStats';

/** 1x4, mine on the right. */
const replay = (over: Partial<Replay> = {}): Replay => ({
    id: 'x', playerName: 'Ada', rows: 1, cols: 4, won: true, durationMs: 3000, threeBV: 1, solvedThreeBV: 1,
    clicks: 3, players: 1, createdAt: '', mines: [3],
    moves: [[0, 2, 3, []], [1000, 2, 3, []], [3000, 0, 0, [0, 1, 2]]],
    ...over,
});

test('counts neighbours without wrapping round a row', () => {
    expect(nearbyMinesOf({ rows: 2, cols: 3, mines: [2] })).toEqual([0, 1, 0, 0, 1, 1]);
});

test('plays flags on and off, then the opening', () => {
    expect(boardAt(replay(), 0)).toEqual(['closed', 'closed', 'closed', 'flagged']);
    expect(boardAt(replay(), 1500)).toEqual(['closed', 'closed', 'closed', 'closed']);
    expect(boardAt(replay(), 3000)).toEqual(['open', 'open', 'open', 'flagged']);
});

test('a loss ends with its mines showing', () => {
    const lost = replay({ won: false, durationMs: 500, moves: [[500, 0, 3, [3]]] });
    expect(boardAt(lost, 499)[3]).toBe('closed');
    expect(boardAt(lost, 500)[3]).toBe('mine');
});

test('words the numbers', () => {
    expect(speedOf({ solvedThreeBV: 170, clicks: 1, durationMs: 60_000 })).toBe('2.83');
    expect(efficiencyOf({ solvedThreeBV: 50, clicks: 100, durationMs: 1 })).toBe('50%');
    expect(speedOf({ solvedThreeBV: 1, clicks: 0, durationMs: 0 })).toBe('—');
    expect(formatRunTime(9_429)).toBe('9.42');
    expect(formatRunTime(63_070)).toBe('1:03.07');
});
