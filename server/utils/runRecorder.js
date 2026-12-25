/**
 * What happens to a finished co-op run: its numbers go to the room, and a
 * solo clear of a classic board goes to the rankings. Best-effort, like
 * statsRecorder: a database problem never touches the game.
 */

const { io } = require('./initializeClient');
const { isDbEnabled } = require('./initializePgClient');
const runLog = require('./runLog');
const clearsRepo = require('../data/clearsRepo');
const replaysRepo = require('../data/replaysRepo');
const { isPlausible } = require('../domain/runMetrics');
const { CLASSIC_BOARDS } = require('../../shared/boardConfig');
const { SERVER_EVENTS } = require('../../shared/events');

const classicBoardOf = ({ rows, cols, mines }) =>
    CLASSIC_BOARDS.find((b) => b.rows === rows && b.cols === cols && b.mines === mines) ?? null;

/** Saves the run once, however many times it is asked for. Resolves to the replay's id. */
const saveOnce = (run, save) => {
    if (!run.saved) {
        // Nothing stored leaves the run free to be saved again.
        run.saved = save().then(
            (id) => {
                if (!id) run.saved = null;
                return id;
            },
            (error) => {
                run.saved = null;
                throw error;
            },
        );
    }
    return run.saved;
};

const rankClear = async (run) => {
    const user = io.sockets.sockets.get(run.soloActor)?.data?.user;
    const board = classicBoardOf(run.result);
    if (!user || !board || !isPlausible(run.result)) return;
    // Resolves null when it was not a personal best: nothing is stored then.
    await saveOnce(run, () => clearsRepo.recordClear(user, board.id, run.result, runLog.replayDataOf(run)));
};

/** Call once the outcome is stored and announced. Never throws. */
const finishRun = (room, outcome) => {
    try {
        const run = runLog.finish(room, outcome);
        if (!run) return;
        const { threeBV, solvedThreeBV, clicks, durationMs } = run.result;
        io.to(room).emit(SERVER_EVENTS.RUN_STATS, {
            runId: run.startedAt, threeBV, solvedThreeBV, clicks, durationMs, canShare: run.complete && isDbEnabled(),
        });
        if (run.soloActor && isDbEnabled()) {
            rankClear(run).catch((error) => console.error('Ranked clear dropped:', error.message));
        }
    } catch (error) {
        console.error('Run stats dropped:', error.message);
    }
};

/**
 * Stores the room's finished game as a link anyone can open. Null when there is
 * none to share, or `runId` names an earlier one. Older clients send no `runId`.
 */
const shareRun = async (room, { user, name, runId }) => {
    const run = runLog.finished(room);
    if (!run || !isDbEnabled() || (runId !== undefined && runId !== run.startedAt)) return null;
    const create = () => replaysRepo.create(
        { userId: user?.id ?? null, playerName: name, ...run.result }, runLog.replayDataOf(run));
    // Twice, because the first answer may be a ranking attempt that kept nothing,
    // or a ranked replay since deleted by a faster time.
    for (let attempt = 0; attempt < 2; attempt++) {
        const saving = saveOnce(run, create);
        const id = await saving;
        if (id && (await replaysRepo.markShared(id))) return id;
        if (run.saved === saving) run.saved = null;
    }
    return null;
};

module.exports = { finishRun, shareRun };
