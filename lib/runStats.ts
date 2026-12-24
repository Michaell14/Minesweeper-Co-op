/** Wording for the skill numbers, shared by the summary, the rankings and replays. */

export interface RunNumbers {
    solvedThreeBV: number;
    clicks: number;
    durationMs: number;
}

/** 3BV solved per second. */
export const speedOf = ({ solvedThreeBV, durationMs }: RunNumbers) =>
    durationMs > 0 ? (solvedThreeBV / (durationMs / 1000)).toFixed(2) : '—';

/** Fewest clicks needed over clicks made. Chording can push it past 100%. */
export const efficiencyOf = ({ solvedThreeBV, clicks }: RunNumbers) =>
    clicks > 0 ? `${Math.round((solvedThreeBV / clicks) * 100)}%` : '—';

/** A time to the hundredth, for comparing runs: 9.42, 1:03.07. */
export const formatRunTime = (ms: number) => {
    const hundredths = Math.floor(Math.max(0, ms) / 10);
    const minutes = Math.floor(hundredths / 6000);
    const seconds = ((hundredths % 6000) / 100).toFixed(2);
    return minutes > 0 ? `${minutes}:${seconds.padStart(5, '0')}` : seconds;
};
