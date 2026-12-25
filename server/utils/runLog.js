/**
 * Every move of the co-op games in play, in process memory. Redis is metered
 * per operation, so nothing here touches it: a restart loses the log, and the
 * game then finishes without stats or a replay. Safe because every socket
 * lives in this process.
 */

const { threeBVOf } = require('../domain/runMetrics');

const MAX_RUNS = 500;
const MAX_MOVES = 5000;

const KINDS = { open: 0, chord: 1, flag: 2 };

/** room -> run, oldest first. */
const runs = new Map();

const minesOf = (board) => {
    const mines = [];
    board.forEach((row, r) => row.forEach((cell, c) => { if (cell.isMine) mines.push(r * row.length + c); }));
    return mines;
};

/** A board was just dealt. `players` is everyone in the room at that moment. */
const begin = (room, { board, startedAt, players, soloRules }) => {
    runs.delete(room);
    if (runs.size >= MAX_RUNS) runs.delete(runs.keys().next().value);
    runs.set(room, {
        cols: board[0].length,
        rows: board.length,
        mines: minesOf(board),
        startedAt,
        soloRules,
        shared: players.length > 1,
        actors: new Set(),
        clicks: 0,
        moves: [],
        complete: true,
        result: null,
        saved: null,
    });
};

/** One accepted action. `opened` is the cells it uncovered, in order; `at` is when, if not now. */
const record = (room, { kind, actor, row, col, opened = [], at = Date.now() }) => {
    const run = runs.get(room);
    if (!run || run.result) return;
    run.actors.add(actor);
    run.clicks++;
    if (kind === 'chord' && opened.length === 0) return;
    if (run.moves.length >= MAX_MOVES) {
        run.complete = false;
        return;
    }
    run.moves.push([
        at - run.startedAt,
        KINDS[kind],
        row * run.cols + col,
        opened.map((cell) => cell.row * run.cols + cell.col),
    ]);
};

/** Someone else is in the room, so this is no longer one player's clear. */
const markShared = (room) => {
    const run = runs.get(room);
    if (run) run.shared = true;
};

/** A reconnect: the same player on a new socket. */
const handOver = (room, from, to) => {
    const run = runs.get(room);
    if (run && run.actors.delete(from)) run.actors.add(to);
};

/** Closes the run and works out its numbers. Null when it was not watched from the start. */
const finish = (room, { board, won, endedAt }) => {
    const run = runs.get(room);
    if (!run || run.result) return null;
    const { total, solved } = threeBVOf(board);
    run.result = {
        rows: run.rows,
        cols: run.cols,
        mines: run.mines.length,
        won,
        durationMs: Math.max(0, endedAt - run.startedAt),
        threeBV: total,
        solvedThreeBV: solved,
        clicks: run.clicks,
        players: run.actors.size,
    };
    // One player, alone throughout, under classic rules, with every move on record.
    run.soloActor = won && run.soloRules && !run.shared && run.complete && run.actors.size === 1
        ? [...run.actors][0]
        : null;
    return run;
};

/** The finished run, or null: nothing to replay until a game is over. */
const finished = (room) => {
    const run = runs.get(room);
    return run && run.result && run.complete ? run : null;
};

const replayDataOf = (run) => ({ mines: run.mines, moves: run.moves });

const drop = (room) => runs.delete(room);
const clear = () => runs.clear();

module.exports = { begin, record, markShared, handOver, finish, finished, replayDataOf, drop, clear, MAX_MOVES };
