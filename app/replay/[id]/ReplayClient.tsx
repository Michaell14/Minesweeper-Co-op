'use client'
import React from 'react';
import { ButtonLink } from '@/components/ds';
import ReplayPlayer from '@/components/replay/ReplayPlayer';
import { fetchReplay } from '@/lib/rankingsApi';
import type { Replay } from '@/lib/replay';

export default function ReplayClient({ id }: { id: string }) {
    const [replay, setReplay] = React.useState<Replay | 'loading' | 'missing' | null>('loading');

    React.useEffect(() => {
        let cancelled = false;
        void fetchReplay(id).then((answer) => { if (!cancelled) setReplay(answer); });
        return () => { cancelled = true; };
    }, [id]);

    return (
        <main className="max-w-[1350px] mx-auto px-4 pt-10 pb-24 text-center">
            {replay === 'loading' && <p className="text-pixel-sm text-ink-muted">Loading the replay…</p>}
            {replay === 'missing' && (
                <>
                    <h1 className="text-pixel-xl">This replay is gone</h1>
                    <p className="text-pixel-sm text-ink-muted mt-3">Shared replays are kept for 90 days.</p>
                </>
            )}
            {replay === null && <p className="text-pixel-sm" role="alert">The replay could not be loaded. Try again in a minute.</p>}
            {replay !== null && typeof replay === 'object' && <ReplayPlayer replay={replay} />}
            <div className="mt-8"><ButtonLink href="/" size="sm" intent="primary">Play a board yourself</ButtonLink></div>
        </main>
    );
}
