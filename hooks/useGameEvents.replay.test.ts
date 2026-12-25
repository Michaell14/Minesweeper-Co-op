// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useMinesweeperStore } from '@/app/store';
import { CLIENT_EVENTS, SERVER_EVENTS } from '@/shared/events';
import type { AppSocket } from '@/lib/initSocket';
import { useGameActions } from './useGameActions';
import { useGameEvents } from './useGameEvents';

vi.mock('@/lib/confetti', () => ({ shootConfetti: vi.fn() }));

const statsOf = (runId: number) => ({ runId, threeBV: 10, solvedThreeBV: 10, clicks: 12, durationMs: 9_000, canShare: true });
const state = () => useMinesweeperStore.getState();

beforeEach(() => {
    useMinesweeperStore.setState(useMinesweeperStore.getInitialState(), true);
    state().setRoom('ROOM');
    state().setPlayerJoined(true);
});

test('a slow save for the last game does not land on this one', () => {
    const socket = { id: 'me', emit: vi.fn() } as unknown as AppSocket;
    const events = useGameEvents(socket, vi.fn());
    const { shareReplay } = renderHook(() => useGameActions(socket)).result.current;

    act(() => { events[SERVER_EVENTS.RUN_STATS]!(statsOf(1)); shareReplay(); });
    act(() => { events[SERVER_EVENTS.RESET_EVERYONE]!(); events[SERVER_EVENTS.RUN_STATS]!(statsOf(2)); shareReplay(); });
    expect(socket.emit).toHaveBeenLastCalledWith(CLIENT_EVENTS.SHARE_REPLAY, { room: 'ROOM', runId: 2 });

    act(() => events[SERVER_EVENTS.REPLAY_SAVED]!({ room: 'ROOM', id: 'first', runId: 1 }));
    expect(state()).toMatchObject({ replayState: 'saving', replayId: null });
    act(() => events[SERVER_EVENTS.REPLAY_SAVED]!({ room: 'ROOM', id: 'second', runId: 2 }));
    expect(state()).toMatchObject({ replayState: 'saved', replayId: 'second' });
});
