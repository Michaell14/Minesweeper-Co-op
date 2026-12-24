/**
 * The client store, assembled from slices. Consumers import from `@/app/store`.
 * Always subscribe with a selector rather than calling the hook bare, or the
 * component re-renders on every unrelated write, including remote hovers.
 */
import { create } from 'zustand';
import { createGameSlice, type GameSlice } from './gameSlice';
import { createBoardConfigSlice, type BoardConfigSlice } from './boardConfigSlice';
import { createRoomSlice, type RoomSlice } from './roomSlice';
import { createPvpSlice, type PvpSlice } from './pvpSlice';
import { createInputSlice, type InputSlice } from './inputSlice';
import { createDailySlice, type DailySlice } from './dailySlice';
import { createSettingsSlice, type SettingsSlice } from './settingsSlice';
import { createAchievementsSlice, type AchievementsSlice } from './achievementsSlice';
import { createFriendsSlice, type FriendsSlice } from './friendsSlice';
import { createBestsSlice, type BestsSlice } from './bestsSlice';
import { createConnectionSlice, type ConnectionSlice } from './connectionSlice';
import { createRunSlice, type RunSlice } from './runSlice';

export type MinesweeperState =
    GameSlice &
    BoardConfigSlice &
    RoomSlice &
    PvpSlice &
    InputSlice &
    DailySlice &
    SettingsSlice &
    AchievementsSlice &
    FriendsSlice &
    BestsSlice &
    ConnectionSlice &
    RunSlice;

export const useMinesweeperStore = create<MinesweeperState>()((...a) => ({
    ...createGameSlice(...a),
    ...createBoardConfigSlice(...a),
    ...createRoomSlice(...a),
    ...createPvpSlice(...a),
    ...createInputSlice(...a),
    ...createDailySlice(...a),
    ...createSettingsSlice(...a),
    ...createAchievementsSlice(...a),
    ...createFriendsSlice(...a),
    ...createBestsSlice(...a),
    ...createConnectionSlice(...a),
    ...createRunSlice(...a),
}));
