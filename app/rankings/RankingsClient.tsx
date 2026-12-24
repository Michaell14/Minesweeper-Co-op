'use client'
import React from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { NameWithAvatar, Panel, RadioCard, RadioCardGroup, Table } from '@/components/ds';
import VisibilityToggle from '@/components/VisibilityToggle';
import { CLASSIC_BOARDS } from '@/shared/boardConfig';
import { fetchLadder, fetchRanking, type LadderEntry, type RankingEntry } from '@/lib/rankingsApi';
import { formatRunTime, speedOf } from '@/lib/runStats';

type Rows<T> = T[] | 'loading' | null;

/** Loads a table, dropping an answer that lands after the choice it was for has changed. */
function useRows<T>(load: () => Promise<T[] | null>, deps: React.DependencyList): Rows<T> {
    const [rows, setRows] = React.useState<Rows<T>>('loading');
    React.useEffect(() => {
        let cancelled = false;
        setRows('loading');
        void load().then((answer) => { if (!cancelled) setRows(answer); });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
    return rows;
}

const Player = ({ entry }: { entry: { name: string; avatar: string; publicId: string } }) => (
    <Link href={`/player/${entry.publicId}`} className="underline">
        <NameWithAvatar avatar={entry.avatar}>{entry.name}</NameWithAvatar>
    </Link>
);

function Status({ rows, empty }: { rows: Rows<unknown>; empty: string }) {
    if (rows === 'loading') return <p className="text-pixel-sm text-ink-muted" role="status">Loading…</p>;
    if (rows === null) return <p className="text-pixel-sm" role="alert">Rankings are unavailable right now. Try again in a minute.</p>;
    return rows.length === 0 ? <p className="text-pixel-sm text-ink-muted">{empty}</p> : null;
}

export default function RankingsClient() {
    const { status } = useSession();
    const [board, setBoard] = React.useState(CLASSIC_BOARDS[0].id);
    const [range, setRange] = React.useState<string>('week');
    // Bumped when the viewer's own visibility changes, so they see themselves appear.
    const [version, setVersion] = React.useState(0);

    const times = useRows<RankingEntry>(() => fetchRanking(board, range === 'all' ? 'all' : 'week'), [board, range, version]);
    const ladder = useRows<LadderEntry>(fetchLadder, [version]);

    return (
        <main className="max-w-3xl mx-auto px-6 pt-10 pb-24">
            <h1 className="text-pixel-2xl mb-3">Rankings</h1>
            <p className="text-pixel-xs text-ink-muted mb-8">
                Solo clears of the classic boards from the <Link href="/" className="underline">front page</Link>, timed
                by the server. Play signed in to be ranked.
            </p>

            {status === 'authenticated' && (
                <Panel title="You" className="mb-8">
                    <VisibilityToggle onChange={() => setVersion((v) => v + 1)} />
                </Panel>
            )}

            <section aria-labelledby="fastest" className="mb-8">
                <Panel title={<span id="fastest">Fastest clears</span>}>
                    <RadioCardGroup name="rankingBoard" value={board} onChange={setBoard} ariaLabel="Board" wrap>
                        {CLASSIC_BOARDS.map((b) => <RadioCard key={b.id} value={b.id} label={b.title} />)}
                    </RadioCardGroup>
                    <RadioCardGroup name="rankingRange" value={range} onChange={setRange} ariaLabel="Period" className="mt-3 mb-4" wrap>
                        <RadioCard value="week" label="This week" />
                        <RadioCard value="all" label="All time" />
                    </RadioCardGroup>
                    <Status rows={times} empty="Nobody yet. The first public clear takes the top spot." />
                    {Array.isArray(times) && times.length > 0 && (
                        <div className="overflow-x-auto">
                            <Table aria-label="Fastest clears">
                                <thead><tr><th>#</th><th>Player</th><th>Time</th><th>3BV/s</th><th>Replay</th></tr></thead>
                                <tbody>
                                    {times.map((entry, i) => (
                                        <tr key={entry.publicId}>
                                            <td>{i + 1}</td>
                                            <td><Player entry={entry} /></td>
                                            <td>{formatRunTime(entry.durationMs)}</td>
                                            <td>{speedOf({ solvedThreeBV: entry.threeBV, ...entry })}</td>
                                            <td>
                                                {entry.replayId
                                                    ? <Link href={`/replay/${entry.replayId}`} className="underline" aria-label={`Watch ${entry.name}'s run`}>Watch</Link>
                                                    : '—'}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </Table>
                        </div>
                    )}
                </Panel>
            </section>

            <section aria-labelledby="ladder">
                <Panel title={<span id="ladder">Ranked 1v1</span>}>
                    <p className="text-pixel-xs text-ink-muted mb-4">
                        A Quick Match counts when both players are signed in. The first race of each match is rated; rematches are for fun.
                    </p>
                    <Status rows={ladder} empty="No public ratings yet." />
                    {Array.isArray(ladder) && ladder.length > 0 && (
                        <div className="overflow-x-auto">
                            <Table aria-label="Ranked 1v1 ladder">
                                <thead><tr><th>#</th><th>Player</th><th>Rating</th><th>Won</th><th>Played</th></tr></thead>
                                <tbody>
                                    {ladder.map((entry, i) => (
                                        <tr key={entry.publicId}>
                                            <td>{i + 1}</td>
                                            <td><Player entry={entry} /></td>
                                            <td>{entry.rating}</td>
                                            <td>{entry.wins}</td>
                                            <td>{entry.games}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </Table>
                        </div>
                    )}
                </Panel>
            </section>
        </main>
    );
}
