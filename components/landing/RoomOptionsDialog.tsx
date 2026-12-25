"use client";

import React from 'react';
import { useMinesweeperStore } from '@/app/store';
import { Dialog, DialogClose, Field, RadioCard, RadioCardGroup } from "@/components/ds";
import { BOARD_SIZES, CUSTOM_SIZE, DIFFICULTY_LEVELS, mineCountFor } from "@/shared/boardConfig";
import BestForBoard from '@/components/game/BestForBoard';
import { DIALOGS, openDialog } from "@/lib/dialogs";

/** A radio card's one-line description, sized so four cards on a row stay one line tall. */
const CardNote = ({ children }: { children: React.ReactNode }) => (
    <span className="whitespace-nowrap text-pixel-xs">{children}</span>
);

interface OptionRowProps {
    label: string;
    ariaLabel: string;
    /** Radio `name`, unique per row so the groups don't fight. */
    name: string;
    value: string;
    onChange: (value: string) => void;
    children: React.ReactNode;
}

const OptionRow = ({ label, ariaLabel, name, value, onChange, children }: OptionRowProps) => (
    <Field label={label} className="mt-4">
        <RadioCardGroup name={name} value={value} onChange={onChange} ariaLabel={ariaLabel}>
            {children}
        </RadioCardGroup>
    </Field>
);

/** Everything about a new room beyond the front page's one difficulty pick. Writes straight to the store. */
export default function RoomOptionsDialog() {
    const numRows = useMinesweeperStore((state) => state.numRows);
    const numCols = useMinesweeperStore((state) => state.numCols);
    const boardSize = useMinesweeperStore((state) => state.boardSize);
    const difficulty = useMinesweeperStore((state) => state.difficulty);
    const relaxed = useMinesweeperStore((state) => state.relaxed);
    const setRelaxed = useMinesweeperStore((state) => state.setRelaxed);
    const mode = useMinesweeperStore((state) => state.mode);
    const setMode = useMinesweeperStore((state) => state.setMode);
    const setBoardConfig = useMinesweeperStore((state) => state.setBoardConfig);

    return (
        <Dialog
            id={DIALOGS.roomOptions}
            title="Room settings"
            className="w-full max-w-2xl"
            actions={<DialogClose intent="primary">Done</DialogClose>}>
            <OptionRow
                label="Mode:"
                ariaLabel="Select game mode"
                name="mode"
                value={mode}
                onChange={(v) => setMode(v as "co-op" | "pvp")}>
                <RadioCard label="Co-op" description={<span className="text-pixel-2xs">Solve together</span>} value="co-op" />
                <RadioCard label="PvP" description={<span className="text-pixel-2xs">Race a friend</span>} value="pvp" />
            </OptionRow>

            <OptionRow
                label="Board size:"
                ariaLabel="Select board size"
                name="boardSize"
                value={boardSize}
                onChange={(v) => { if (v !== CUSTOM_SIZE) setBoardConfig(v, difficulty); }}>
                {BOARD_SIZES.map((item) => (
                    <RadioCard
                        label={item.title}
                        description={<CardNote>{item.rows}x{item.cols}</CardNote>}
                        key={item.title}
                        value={item.title}
                    />
                ))}
                {/* Custom opens the dimensions dialog on every click, even when
                    already selected: that is what onSelect is for. */}
                <RadioCard
                    description={<CardNote>{boardSize === CUSTOM_SIZE ? `${numRows}x${numCols}` : `__x__`}</CardNote>}
                    label={CUSTOM_SIZE}
                    value={CUSTOM_SIZE}
                    onSelect={() => openDialog(DIALOGS.custom)}
                />
            </OptionRow>

            <OptionRow
                label="Difficulty:"
                ariaLabel="Select game difficulty"
                name="difficulty"
                value={difficulty}
                onChange={(v) => setBoardConfig(boardSize, v)}>
                {DIFFICULTY_LEVELS.map((level) => (
                    <RadioCard
                        label={level.title}
                        description={<CardNote>{mineCountFor(numRows, numCols, level.title)} mines</CardNote>}
                        key={level.title}
                        value={level.title}
                    />
                ))}
            </OptionRow>

            {mode === 'co-op' && (
                <OptionRow label="Co-op rules:" ariaLabel="Co-op rules" name="coop-rules"
                    value={relaxed ? 'relaxed' : 'classic'} onChange={(value) => setRelaxed(value === 'relaxed')}>
                    <RadioCard label="Standard" value="relaxed" description={<span className="text-pixel-2xs">Three shared lives</span>} />
                    <RadioCard label="Sudden death" value="classic" description={<span className="text-pixel-2xs">One mine ends the game</span>} />
                </OptionRow>
            )}
            <BestForBoard />
        </Dialog>
    );
}
