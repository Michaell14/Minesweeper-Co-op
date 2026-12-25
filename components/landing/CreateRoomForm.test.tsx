// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useMinesweeperStore } from '@/app/store';
import { DIALOGS } from '@/lib/dialogs';
import CreateRoomForm from './CreateRoomForm';
import RoomOptionsDialog from './RoomOptionsDialog';
vi.mock('@/lib/roomCode', () => ({ generateRoomCode: vi.fn(() => 'fresh-canyon') }));
vi.mock('@/lib/dialogs', async () => ({
    ...await vi.importActual<typeof import('@/lib/dialogs')>('@/lib/dialogs'),
    openDialog: (id: string) => { (document.getElementById(id) as HTMLDialogElement).open = true; },
}));
beforeEach(() => useMinesweeperStore.setState(useMinesweeperStore.getInitialState(), true));

test('one button, and a line saying what it makes', () => {
    const createRoom = vi.fn();
    render(<CreateRoomForm createRoom={createRoom} />);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Intermediate, 3 shared lives')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create a room' }));
    expect(useMinesweeperStore.getState().room).toBe('fresh-canyon');
    expect(createRoom).toHaveBeenCalledOnce();
});

test('Change opens every option, and the line follows what is picked', () => {
    render(<><CreateRoomForm /><RoomOptionsDialog /></>);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change room settings' }));
    expect((document.getElementById(DIALOGS.roomOptions) as HTMLDialogElement).open).toBe(true);
    expect(screen.getAllByRole('radiogroup')).toHaveLength(4);

    fireEvent.click(screen.getByRole('radio', { name: /Large/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Hard/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Sudden death/ }));
    expect(screen.getByText('Large board, Hard, sudden death')).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: /PvP/ }));
    expect(screen.getAllByRole('radiogroup')).toHaveLength(3);
    expect(screen.getByText('Large board, Hard, race a friend')).toBeTruthy();

    act(() => useMinesweeperStore.getState().setBoardConfig('Custom', 'Easy', { rows: 12, cols: 15 }));
    expect(screen.getByText('12x15 board, Easy, race a friend')).toBeTruthy();
});

test('retry generates a fresh code and reuses the confirmed identity without another name dialog', () => {
    const retryCreateRoom = vi.fn();
    useMinesweeperStore.setState({ room: 'taken', name: 'Alice', relaxed: true });
    render(<CreateRoomForm retryCreateRoom={retryCreateRoom} />);
    expect(retryCreateRoom).not.toHaveBeenCalled();
    act(() => useMinesweeperStore.getState().requestNewRoomCode());
    expect(retryCreateRoom).toHaveBeenCalledOnce();
    expect(useMinesweeperStore.getState()).toMatchObject({ room: 'fresh-canyon', name: 'Alice', relaxed: true });
});
