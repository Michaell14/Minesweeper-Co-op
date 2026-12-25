'use client'
import React from 'react';
import Link from 'next/link';
import { Avatar, Badge, Panel, Table } from '@/components/ds';
import { ACHIEVEMENTS } from '@/shared/achievements';
import { CLASSIC_BOARDS } from '@/shared/boardConfig';
import { fetchPlayer, type PublicPlayer } from '@/lib/rankingsApi';
import { formatRunTime, speedOf } from '@/lib/runStats';

export default function PlayerClient({ id }: { id: string }) {
    const [player, setPlayer] = React.useState<PublicPlayer | 'loading' | 'missing' | null>('loading');

    React.useEffect(() => {
        let cancelled = false;
        void fetchPlayer(id).then((answer) => { if (!cancelled) setPlayer(answer); });
        return () => { cancelled = true; };
    }, [id]);

    return (
        <main className="max-w-3xl mx-auto px-6 pt-10 pb-24">
            {player === 'loading' && <p className="text-pixel-sm text-ink-muted">Loading…</p>}
            {player === null && <p className="text-pixel-sm" role="alert">This profile could not be loaded. Try again in a minute.</p>}
            {player === 'missing' && (
                <>
                    <h1 className="text-pixel-xl">No public profile here</h1>
                    <p className="text-pixel-sm text-ink-muted mt-3">The link is wrong, or the player keeps their profile private.</p>
                </>
            )}
            {player !== null && typeof player === 'object' && <Profile player={player} />}
            <p className="mt-8"><Link href="/rankings" className="text-pixel-sm underline">All rankings</Link></p>
        </main>
    );
}

function Profile({ player }: { player: PublicPlayer }) {
    const { stats, rating } = player;
    const earned = ACHIEVEMENTS.filter((a) => player.achievements.includes(a.id));
    const modes: [string, number, number][] = [
        ['Solo and co-op', stats.coopGames, stats.coopWins],
        ['PVP', stats.pvpGames, stats.pvpWins],
        ['Daily', stats.dailyGames, stats.dailyWins],
    ];

    return (
        <>
            <div className="flex items-center gap-4 mb-8">
                <Avatar id={player.avatar} size={48} />
                <div>
                    <h1 className="text-pixel-2xl">{player.name}</h1>
                    {rating && rating.games > 0 && (
                        <p className="text-pixel-xs text-ink-muted m-0 mt-1">
                            Ranked 1v1: {rating.rating} ({rating.wins} won of {rating.games})
                        </p>
                    )}
                </div>
            </div>

            <Panel title="Fastest solo clears" className="mb-8">
                <Table aria-label="Fastest solo clears">
                    <thead><tr><th>Board</th><th>Time</th><th>3BV/s</th><th>Replay</th></tr></thead>
                    <tbody>
                        {CLASSIC_BOARDS.map((board) => {
                            const best = player.bests.find((b) => b.board === board.id);
                            return (
                                <tr key={board.id}>
                                    <td>{board.title}</td>
                                    <td>{best ? formatRunTime(best.durationMs) : '—'}</td>
                                    <td>{best ? speedOf({ solvedThreeBV: best.threeBV, ...best }) : '—'}</td>
                                    <td>{best?.replayId ? <Link href={`/replay/${best.replayId}`} className="underline">Watch</Link> : '—'}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </Table>
            </Panel>

            <Panel title="Games" className="mb-8">
                <Table aria-label="Games and wins by mode">
                    <thead><tr><th>Mode</th><th>Games</th><th>Wins</th></tr></thead>
                    <tbody>
                        {modes.map(([label, games, wins]) => (
                            <tr key={label}><td>{label}</td><td>{games}</td><td>{wins}</td></tr>
                        ))}
                    </tbody>
                </Table>
            </Panel>

            {earned.length > 0 && (
                <Panel title="Badges">
                    <ul className="flex flex-wrap gap-2 m-0 p-0 list-none">
                        {earned.map((a) => <li key={a.id}><Badge>{a.name}</Badge></li>)}
                    </ul>
                </Panel>
            )}
        </>
    );
}
