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

it('starts on the nearest square when the click lands in a gap', () => {
    render(<QuickPlay startSolo={startSolo} />);
    fireEvent.click(screen.getByRole('radio', { name: /Expert/ }));
    const board = screen.getByTestId('solo-board');
    board.getBoundingClientRect = () => ({ left: 100, top: 50, width: 300, height: 160 }) as DOMRect;
    fireEvent.click(board, { clientX: 255, clientY: 75 });
    expect(startSolo).toHaveBeenLastCalledWith(EXPERT, 2, 15);
    // The frame itself is past the last cell.
    fireEvent.click(board, { clientX: 400, clientY: 210 });
    expect(startSolo).toHaveBeenLastCalledWith(EXPERT, 15, 29);
});

it('gives a new room the same board, picked now or remembered', () => {
    localStorage.setItem('minesweeper_solo_board', 'expert');
    render(<QuickPlay startSolo={startSolo} />);
    expect(useMinesweeperStore.getState()).toMatchObject({ numRows: 16, numCols: 30, numMines: 99 });
    fireEvent.click(screen.getByRole('radio', { name: /Intermediate/ }));
    expect(useMinesweeperStore.getState()).toMatchObject({ numRows: 16, numCols: 16, numMines: 40 });
});

it('shows the wait where the hint was', () => {
    useMinesweeperStore.getState().setJoinPending('solo');
    render(<QuickPlay startSolo={startSolo} />);
    expect(screen.getByRole('status').textContent).toBe('Starting your game…');
    expect(screen.queryByText(/any square to play solo/)).toBeNull();
});
