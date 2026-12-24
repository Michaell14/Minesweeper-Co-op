// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import QuickPlay from './QuickPlay';
import { useMinesweeperStore } from '@/app/store';

const startSolo = vi.fn();
const EXPERT = expect.objectContaining({ rows: 16, cols: 30, mines: 99 });

beforeEach(() => {
    startSolo.mockReset();
    localStorage.clear();
    useMinesweeperStore.getState().setJoinPending(null);
});
afterEach(cleanup);

it('starts on the square that was clicked', () => {
    render(<QuickPlay startSolo={startSolo} />);
    fireEvent.click(screen.getByRole('radio', { name: /Expert/ }));
    fireEvent.click(screen.getByTestId('solo-board').querySelector('[data-solo-cell="65"]')!);
    expect(startSolo).toHaveBeenCalledWith(EXPERT, 2, 5);
});

it('has a named button for anyone who cannot click the picture', () => {
    render(<QuickPlay startSolo={startSolo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start Beginner game' }));
    expect(startSolo).toHaveBeenCalledWith(expect.objectContaining({ rows: 9, cols: 9, mines: 10 }), 4, 4);
});

it('ignores clicks while a game is already starting', () => {
    useMinesweeperStore.getState().setJoinPending('solo');
    render(<QuickPlay startSolo={startSolo} />);
    fireEvent.click(screen.getByTestId('solo-board').querySelector('[data-solo-cell="0"]')!);
    expect(startSolo).not.toHaveBeenCalled();
});

it('remembers the board picked last time', () => {
    localStorage.setItem('minesweeper_solo_board', 'expert');
    render(<QuickPlay startSolo={startSolo} />);
    expect(screen.getByRole('button', { name: 'Start Expert game' })).toBeTruthy();
});
