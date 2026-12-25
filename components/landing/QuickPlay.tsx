"use client";

import React from 'react';
import { useMinesweeperStore } from '@/app/store';
import { Button, RadioCard, RadioCardGroup, pointerClass } from '@/components/ds';
import type { SoloBoard } from '@/hooks/useGameActions';
import { CLASSIC_BOARDS, DEFAULT_CLASSIC_BOARD } from '@/shared/boardConfig';
import { readSoloBoard, saveSoloBoard } from '@/lib/soloBoard';
import JoinPendingIndicator from '@/components/landing/JoinPendingIndicator';
import styles from '@/components/game/board.module.css';
import preview from './preview.module.css';

export interface QuickPlayProps {
    startSolo: (board: SoloBoard, row: number, col: number) => void;
}

const boardFor = (id: string) => CLASSIC_BOARDS.find((b) => b.id === id) ?? DEFAULT_CLASSIC_BOARD;

/** The square under a click, or the nearest one: on a phone a third of an Expert preview is gaps. */
const cellAt = (event: React.MouseEvent<HTMLElement>, { rows, cols }: SoloBoard): [number, number] => {
    const cell = (event.target as Element).closest<HTMLElement>('[data-solo-cell]');
    if (cell) {
        const index = Number(cell.dataset.soloCell);
        return [Math.floor(index / cols), index % cols];
    }
    const box = event.currentTarget.getBoundingClientRect();
    const along = (offset: number, length: number, count: number) =>
        Math.min(count - 1, Math.max(0, Math.floor((offset / length) * count)));
    return [along(event.clientY - box.top, box.height, rows), along(event.clientX - box.left, box.width, cols)];
};

/**
 * The difficulty picker, and a covered board whose first click starts a real
 * game. The pick also sets the board a new room gets. The board is a picture,
 * not a grid: hidden from assistive tech, which gets the Start button instead,
 * and never a second [role=grid] (CLAUDE.md trap 3).
 */
export default function QuickPlay({ startSolo }: QuickPlayProps) {
    const pending = useMinesweeperStore((state) => state.joinPending !== null);
    const setBoardConfig = useMinesweeperStore((state) => state.setBoardConfig);
    const [boardId, setBoardId] = React.useState(DEFAULT_CLASSIC_BOARD.id);
    const board = boardFor(boardId);

    const apply = React.useCallback((id: string) => {
        const { size, difficulty } = boardFor(id);
        setBoardId(id);
        setBoardConfig(size, difficulty);
    }, [setBoardConfig]);

    // After mount, so the first client render matches SSR.
    React.useEffect(() => apply(readSoloBoard()), [apply]);

    const pick = (id: string) => {
        apply(id);
        saveSoloBoard(id);
    };

    return (
        <section aria-label="Play solo">
            <RadioCardGroup name="soloBoard" value={board.id} onChange={pick} ariaLabel="Select a classic board" segmented>
                {CLASSIC_BOARDS.map((b) => <RadioCard key={b.id} value={b.id} label={b.title} />)}
            </RadioCardGroup>

            <div className={`${preview.stage} mt-3`}>
                <div
                    aria-hidden="true"
                    data-testid="solo-board"
                    className={`${styles.gameBoard} ${preview.board} ${pending ? 'opacity-50' : ''}`}
                    style={{ '--board-cols': board.cols, '--board-rows': board.rows } as React.CSSProperties}
                    onClick={(event) => { if (!pending) startSolo(board, ...cellAt(event, board)); }}
                    onContextMenu={(event) => event.preventDefault()}>
                    {Array.from({ length: board.rows }, (_, r) => (
                        <div key={r} className={styles.gameRow}>
                            {Array.from({ length: board.cols }, (_, c) => (
                                <div
                                    key={c}
                                    data-solo-cell={r * board.cols + c}
                                    className={`${styles.cell} ${styles.closed} ${pointerClass}`}
                                />
                            ))}
                        </div>
                    ))}
                </div>
            </div>

            {/* One slot for the hint, the keyboard's Start button and the wait, so none of them moves the page. */}
            <div className="group relative mt-2 flex min-h-8 items-center justify-center text-center">
                {pending ? <JoinPendingIndicator /> : (
                    <p className="m-0 text-pixel-2xs text-ink-muted group-focus-within:invisible sm:text-pixel-xs">
                        <span className="[@media(pointer:coarse)]:hidden">Click</span>
                        <span className="hidden [@media(pointer:coarse)]:inline">Tap</span>
                        {' '}any square to play solo
                    </p>
                )}
                {/* Hidden on the wrapper: a ds button's outline is a shadow, which clipping its own box leaves showing. */}
                <div className="sr-only focus-within:not-sr-only focus-within:!absolute">
                    <Button
                        size="sm"
                        disabled={pending}
                        onClick={() => startSolo(board, Math.floor(board.rows / 2), Math.floor(board.cols / 2))}>
                        Start {board.title} game
                    </Button>
                </div>
            </div>
        </section>
    );
}
