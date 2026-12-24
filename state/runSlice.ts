import { StateCreator } from 'zustand';
import type { MinesweeperState } from './store';
import type { RatingUpdate, RunStats } from '@/shared/socketPayloads';

/** What the server worked out about the game that just ended. Cleared when the next one begins. */
export interface RunSlice {
    runStats: RunStats | null;
    replayState: 'idle' | 'saving' | 'saved' | 'failed';
    replayId: string | null;
    /** This race moves both players' ratings. */
    pvpRated: boolean;
    ratingUpdate: RatingUpdate | null;

    setRunStats: (stats: RunStats) => void;
    startSavingReplay: () => void;
    setReplaySaved: (id: string | null) => void;
    setRatingUpdate: (update: RatingUpdate) => void;
    resetRun: (pvpRated?: boolean) => void;
}

const CLEARED = { runStats: null, replayState: 'idle', replayId: null, pvpRated: false, ratingUpdate: null } as const;

export const createRunSlice: StateCreator<MinesweeperState, [], [], RunSlice> = (set) => ({
    ...CLEARED,
    setRunStats: (runStats) => set({ runStats }),
    startSavingReplay: () => set({ replayState: 'saving' }),
    setReplaySaved: (replayId) => set({ replayId, replayState: replayId ? 'saved' : 'failed' }),
    setRatingUpdate: (ratingUpdate) => set({ ratingUpdate }),
    resetRun: (pvpRated = false) => set({ ...CLEARED, pvpRated }),
});
