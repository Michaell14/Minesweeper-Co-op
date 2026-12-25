"use client";

import React from 'react';
import { useMinesweeperStore } from '@/app/store';
import { Button, pointerClass } from "@/components/ds";
import { CLASSIC_BOARDS, CUSTOM_SIZE, isValidBoardConfig } from "@/shared/boardConfig";
import { DIALOGS, openDialog } from "@/lib/dialogs";
import { generateRoomCode } from "@/lib/roomCode";

export interface CreateRoomFormProps {
    /**
     * Fired instead of the name dialog when the player's name is known. Null
     * (guest) and undefined (account not resolved yet) both mean ask.
     */
    createRoom?: (() => void) | null;
    retryCreateRoom?: () => void;
}

/** One button and a line saying what it makes; the options live in RoomOptionsDialog. */
export default function CreateRoomForm({ createRoom, retryCreateRoom }: CreateRoomFormProps) {
    const numRows = useMinesweeperStore((state) => state.numRows);
    const numCols = useMinesweeperStore((state) => state.numCols);
    const numMines = useMinesweeperStore((state) => state.numMines);
    const boardSize = useMinesweeperStore((state) => state.boardSize);
    const difficulty = useMinesweeperStore((state) => state.difficulty);
    const relaxed = useMinesweeperStore((state) => state.relaxed);
    const mode = useMinesweeperStore((state) => state.mode);
    const setRoom = useMinesweeperStore((state) => state.setRoom);

    const retryNonce = useMinesweeperStore((state) => state.roomCreateNonce);
    const lastNonce = React.useRef(retryNonce);
    React.useEffect(() => {
        if (retryNonce === lastNonce.current) return;
        lastNonce.current = retryNonce;
        setRoom(generateRoomCode());
        retryCreateRoom?.();
    }, [retryNonce, retryCreateRoom, setRoom]);

    const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        // Unreachable today; kept so a future path that skips setBoardConfig surfaces here.
        if (!isValidBoardConfig(numRows, numCols, numMines)) {
            openDialog(DIALOGS.customError);
            return;
        }
        // zustand sets synchronously, so the room recorded here is the one `createRoom` emits.
        setRoom(generateRoomCode());
        if (createRoom) createRoom();
        else openDialog(DIALOGS.nameCreate);
    };

    const classic = CLASSIC_BOARDS.find((b) => b.size === boardSize && b.difficulty === difficulty);
    const size = boardSize === CUSTOM_SIZE ? `${numRows}x${numCols}` : boardSize;
    const rules = mode === 'pvp' ? 'race a friend' : relaxed ? '3 shared lives' : 'sudden death';

    return (
        <form onSubmit={onSubmit} aria-label="Create new room form">
            <div className="grid">
                <Button type="submit" intent="primary">Create a room</Button>
            </div>
            <p className="m-0 mt-1 flex flex-wrap items-center justify-center gap-x-3 text-pixel-2xs text-ink-muted sm:text-pixel-xs lg:justify-start">
                <span aria-live="polite">
                    {classic ? classic.title : `${size} board, ${difficulty}`}, {rules}
                </span>
                <button
                    type="button"
                    aria-label="Change room settings"
                    onClick={() => openDialog(DIALOGS.roomOptions)}
                    className={`py-2 underline hover:text-ink-muted-hover ${pointerClass}`}>
                    Change
                </button>
            </p>
        </form>
    );
}
