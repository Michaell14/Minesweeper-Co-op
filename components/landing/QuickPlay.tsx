"use client";

import React from 'react';
import { useMinesweeperStore } from '@/app/store';
import { Button, RadioCard, RadioCardGroup, pointerClass } from '@/components/ds';
import type { SoloBoard } from '@/hooks/useGameActions';
import { CLASSIC_BOARDS } from '@/shared/boardConfig';
import { readSoloBoard, saveSoloBoard } from '@/lib/soloBoard';
import styles from '@/components/game/board.module.css';

export interface QuickPlayProps {
    startSolo: (board: SoloBoard, row: number, col: number) => void;
}

/**
 * A covered board on the front page whose first click starts a real game. It
 * is a picture of a board, not a grid: hidden from assistive tech, which gets
 * the Start button instead, and never a second [role=grid] (CLAUDE.md trap 3).
 */
export default function QuickPlay({ startSolo }: QuickPlayProps) {
    const pending = useMinesweeperStore((state) => state.joinPending !== null);
    const [boardId, setBoardId] = React.useState(CLASSIC_BOARDS[0].id);

    // After mount, so the first client render matches SSR.
    React.useEffect(() => setBoardId(readSoloBoard()), []);

    const board = CLASSIC_BOARDS.find((b) => b.id === boardId) ?? CLASSIC_BOARDS[0];

    const pick = (id: string) => {
        setBoardId(id);
        saveSoloBoard(id);
    };

    const onBoardClick = (event: React.MouseEvent) => {
        const cell = (event.target as Element).closest('[data-solo-cell]') as HTMLElement | null;
        if (!cell || pending) return;
        const index = Number(cell.dataset.soloCell);
        startSolo(board, Math.floor(index / board.cols), index % board.cols);
    };

    return (
        <section aria-labelledby="quick-play-title" className="w-full max-w-[1350px] mx-auto mt-6 [container-type:inline-size]">
            <div className="max-w-2xl mx-auto px-4">
                <h2 id="quick-play-title" className="text-pixel-lg">Play now</h2>
                <RadioCardGroup name="soloBoard" value={board.id} onChange={pick} ariaLabel="Select a classic board" className="mt-3" wrap>
                    {CLASSIC_BOARDS.map((b) => (
                        <RadioCard
                            key={b.id}
                            value={b.id}
                            label={b.title}
                            description={<span className="whitespace-nowrap text-pixel-2xs">{b.mines} mines</span>}
                        />
                    ))}
                </RadioCardGroup>
            </div>

            <div className="overflow-x-auto mt-4 px-4">
                <div
                    aria-hidden="true"
                    data-testid="solo-board"
                    data-cell-size="compact"
                    data-wide={board.cols > 16 || undefined}
                    className={`${styles.gameBoard} mx-auto ${pending ? 'opacity-50' : ''}`}
                    style={{ '--board-cols': board.cols, '--board-rows': board.rows } as React.CSSProperties}
                    onClick={onBoardClick}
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

            <div className="flex flex-wrap items-center justify-center gap-3 mt-3">
                <Button
                    intent="primary"
                    size="sm"
                    disabled={pending}
                    onClick={() => startSolo(board, Math.floor(board.rows / 2), Math.floor(board.cols / 2))}
                    aria-label={`Start ${board.title} game`}>
                    Start
                </Button>
                <p className="text-pixel-2xs text-ink-muted m-0">Or click any square. No sign-up, never a forced guess.</p>
            </div>
        </section>
    );
}
