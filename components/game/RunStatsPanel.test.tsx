// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useMinesweeperStore } from '@/app/store';
import RunStatsPanel from './RunStatsPanel';

const stats = { threeBV: 100, solvedThreeBV: 50, clicks: 100, durationMs: 25_000, canShare: true };
beforeEach(() => useMinesweeperStore.getState().resetRun());

test('says nothing when the server counted nothing', () => {
    const { container } = render(<RunStatsPanel shareReplay={vi.fn()} />);
    expect(container.childElementCount).toBe(0);
});

test('shows the numbers, then trades the share button for a link', () => {
    useMinesweeperStore.getState().setRunStats(stats);
    const shareReplay = vi.fn();
    render(<RunStatsPanel shareReplay={shareReplay} />);
    for (const value of ['50/100', '2.00', '50%']) expect(screen.getByText(value)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Share replay' }));
    expect(shareReplay).toHaveBeenCalledOnce();
    act(() => useMinesweeperStore.getState().setReplaySaved(null));
    expect(screen.getByRole('alert')).toBeTruthy();
    act(() => useMinesweeperStore.getState().setReplaySaved('abc'));
    expect(screen.getByRole('button', { name: 'Copy replay link' })).toBeTruthy();
});

test('offers no sharing where replays cannot be saved', () => {
    useMinesweeperStore.getState().setRunStats({ ...stats, canShare: false });
    render(<RunStatsPanel shareReplay={vi.fn()} />);
    expect(screen.queryByRole('button')).toBeNull();
});
