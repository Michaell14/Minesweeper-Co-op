import React from 'react';
import { useMinesweeperStore } from '@/app/store';
import { Button } from '@/components/ds';
import CopyLinkButton from '@/components/CopyLinkButton';
import { efficiencyOf, speedOf } from '@/lib/runStats';
import { shareOrigin } from '@/lib/discord';

/** The skill numbers for a finished co-op run, and the way to share it. */
export default function RunStatsPanel({ shareReplay }: { shareReplay?: () => void }) {
    const stats = useMinesweeperStore((state) => state.runStats);
    const replayState = useMinesweeperStore((state) => state.replayState);
    const replayId = useMinesweeperStore((state) => state.replayId);
    // Absent after a rejoin or a server restart: nobody counted the clicks.
    if (!stats) return null;

    const numbers: [string, string][] = [
        ['3BV', `${stats.solvedThreeBV}/${stats.threeBV}`],
        ['3BV/s', speedOf(stats)],
        ['Efficiency', efficiencyOf(stats)],
    ];
    const origin = shareOrigin();

    return (
        <section aria-label="Run statistics" className="text-center">
            <dl className="flex flex-wrap justify-center gap-x-6 gap-y-2 m-0">
                {numbers.map(([label, value]) => (
                    <div key={label}>
                        <dt className="text-pixel-2xs text-ink-muted">{label}</dt>
                        <dd className="text-pixel-sm m-0">{value}</dd>
                    </div>
                ))}
            </dl>
            <p className="text-pixel-2xs text-ink-muted mt-2 mb-0">3BV is the fewest clicks this board needs.</p>

            {stats.canShare && shareReplay && (
                <div className="mt-3">
                    {replayId ? (
                        <CopyLinkButton url={`${origin}/replay/${replayId}`} label="Copy replay link" />
                    ) : (
                        <Button size="sm" disabled={replayState === 'saving'} onClick={shareReplay}>
                            {replayState === 'saving' ? 'Saving…' : 'Share replay'}
                        </Button>
                    )}
                    {replayState === 'failed' && (
                        <p role="alert" className="text-pixel-2xs mt-2 mb-0">Couldn&apos;t save the replay. Try again.</p>
                    )}
                </div>
            )}
        </section>
    );
}
