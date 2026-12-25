'use client'
import React from 'react';
import { useMinesweeperStore } from '@/app/store';
import { Button, Field, Input, RadioCard, RadioCardGroup } from '@/components/ds';
import JoinPendingIndicator from '@/components/landing/JoinPendingIndicator';
import type { SoloBoard } from '@/hooks/useGameActions';
import { activityRoom, readyDiscord } from '@/lib/discord';
import { CLASSIC_BOARDS } from '@/shared/boardConfig';

/** The front page inside a Discord call: a name, a board, and everyone lands in one room. */
export default function DiscordLobby({ enterRoom }: { enterRoom: (room: string, board: SoloBoard) => void }) {
    const name = useMinesweeperStore((state) => state.name);
    const setName = useMinesweeperStore((state) => state.setName);
    const pending = useMinesweeperStore((state) => state.joinPending !== null);
    const [boardId, setBoardId] = React.useState(CLASSIC_BOARDS[0].id);
    const [error, setError] = React.useState('');

    React.useEffect(() => { void readyDiscord().catch(() => {}); }, []);

    const submit = (event: React.FormEvent) => {
        event.preventDefault();
        const trimmed = name.trim();
        if (!trimmed) {
            setError('Enter a name to continue.');
            return;
        }
        setName(trimmed);
        enterRoom(activityRoom(), CLASSIC_BOARDS.find((b) => b.id === boardId) ?? CLASSIC_BOARDS[0]);
    };

    return (
        <main className="max-w-2xl mx-auto px-4 pt-10 pb-12">
            <h1 className="text-pixel-2xl font-bold text-center">Minesweeper Co-op</h1>
            <p className="text-pixel-xs text-ink-muted text-center mt-3">
                One board for the whole call. The first one in picks its size.
            </p>
            <form onSubmit={submit} className="mt-8 flex flex-col gap-6">
                <Field label="Your name" invalid={!!error} errorText={error}>
                    <Input
                        value={name}
                        maxLength={16}
                        invalid={!!error}
                        aria-invalid={!!error}
                        aria-label="Your name"
                        autoComplete="nickname"
                        onChange={(event) => { setError(''); setName(event.target.value); }}
                    />
                </Field>
                <RadioCardGroup name="discordBoard" value={boardId} onChange={setBoardId} ariaLabel="Board" wrap>
                    {CLASSIC_BOARDS.map((b) => (
                        <RadioCard key={b.id} value={b.id} label={b.title}
                            description={<span className="whitespace-nowrap text-pixel-2xs">{b.mines} mines</span>} />
                    ))}
                </RadioCardGroup>
                <div className="text-center">
                    <Button type="submit" intent="primary" disabled={pending}>Play together</Button>
                </div>
            </form>
            <JoinPendingIndicator className="mt-6" />
        </main>
    );
}
