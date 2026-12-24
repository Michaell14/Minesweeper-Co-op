'use client'
import React from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { Switch } from '@/components/ds';
import { fetchVisibility, saveVisibility, type Visibility } from '@/lib/rankingsApi';

const LABEL = 'Show me in the rankings';

/** The opt-in to being seen. Off until somebody turns it on. */
export default function VisibilityToggle({ onChange }: { onChange?: () => void }) {
    const { status } = useSession();
    const [visibility, setVisibility] = React.useState<Visibility | null>(null);
    const [failed, setFailed] = React.useState(false);

    React.useEffect(() => {
        if (status !== 'authenticated') return;
        let cancelled = false;
        void fetchVisibility().then((answer) => { if (!cancelled) setVisibility(answer); });
        return () => { cancelled = true; };
    }, [status]);

    if (status !== 'authenticated' || !visibility) return null;

    const save = async (isPublic: boolean) => {
        const before = visibility;
        setFailed(false);
        setVisibility({ ...before, isPublic });
        const answer = await saveVisibility(isPublic);
        setVisibility(answer ?? before);
        setFailed(!answer);
        if (answer) onChange?.();
    };

    return (
        <div className="flex items-center justify-between gap-6">
            <div>
                <p className="text-pixel-sm m-0">{LABEL}</p>
                <p className="text-pixel-xs text-ink-muted m-0 mt-1">
                    {visibility.isPublic
                        ? 'Anyone can see your display name, avatar, records, wins and badges.'
                        : 'Your times and rating still count, but only you can see them.'}
                </p>
                {visibility.isPublic && visibility.publicId && (
                    <Link href={`/player/${visibility.publicId}`} className="text-pixel-xs underline">
                        See your public profile
                    </Link>
                )}
                {failed && <p role="alert" className="text-pixel-xs m-0 mt-1">Couldn&apos;t save that. Try again.</p>}
            </div>
            <Switch checked={visibility.isPublic} onChange={(next) => void save(next)} aria-label={LABEL} />
        </div>
    );
}
