// @vitest-environment jsdom
/** Press and hold: flags on touch, and the click after lifting must not open the cell. */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Board from './Board';
import { useMinesweeperStore } from '@/app/store';
import { LONG_PRESS_MS } from '@/lib/longPress';

const props = { toggleFlag: vi.fn(), openCell: vi.fn(), chordCell: vi.fn(), emitCellHover: vi.fn(), handleBoardLeave: vi.fn() };
const closed = { isMine: false, isOpen: false, isFlagged: false, nearbyMines: 0 };

/* jsdom has no PointerEvent, so its fields are set by hand. */
const touch = (el: Element, type: string, x = 0) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x });
    Object.assign(event, { pointerType: 'touch', isPrimary: true });
    fireEvent(el, event);
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    Object.values(props).forEach((fn) => fn.mockReset());
    const store = useMinesweeperStore.getState();
    store.setMode('co-op');
    store.setIsChecked(true);
    store.setBoard([[{ ...closed }, { ...closed }]]);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const firstCell = () => screen.getAllByRole('gridcell')[0];

it('flags on a hold and swallows the click that follows', () => {
    render(<Board {...props} />);
    touch(firstCell(), 'pointerdown');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    touch(firstCell(), 'pointerup');
    fireEvent.contextMenu(firstCell());
    fireEvent.click(firstCell().querySelector('div')!);
    expect(props.toggleFlag).toHaveBeenCalledTimes(1);
    expect(props.toggleFlag).toHaveBeenCalledWith(0, 0);
    expect(props.openCell).not.toHaveBeenCalled();
});

it('opens on a hold in flag mode', () => {
    useMinesweeperStore.getState().setIsChecked(false);
    render(<Board {...props} />);
    touch(firstCell(), 'pointerdown');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(props.openCell).toHaveBeenCalledWith(0, 0);
});

it('does nothing when the finger is scrolling', () => {
    render(<Board {...props} />);
    touch(firstCell(), 'pointerdown');
    touch(firstCell(), 'pointermove', 40);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(props.toggleFlag).not.toHaveBeenCalled();
});

it('leaves an ordinary tap alone', () => {
    render(<Board {...props} />);
    touch(firstCell(), 'pointerdown');
    touch(firstCell(), 'pointerup');
    fireEvent.click(firstCell().querySelector('div')!);
    expect(props.openCell).toHaveBeenCalledWith(0, 0);
});
