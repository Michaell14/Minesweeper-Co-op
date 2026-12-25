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
    /** What the server last confirmed; the switch itself moves at once. */
    const confirmed = React.useRef<Visibility | null>(null);
    const latest = React.useRef(0);
    const queue = React.useRef(Promise.resolve());

    React.useEffect(() => {
        if (status !== 'authenticated') return;
        let cancelled = false;
        void fetchVisibility().then((answer) => {
            if (cancelled) return;
            confirmed.current = answer;
            setVisibility(answer);
        });
        return () => { cancelled = true; };
    }, [status]);

    if (status !== 'authenticated' || !visibility) return null;

    /** One save at a time, in click order: an old "on" landing after "off" would undo it. */
    const save = (isPublic: boolean) => {
        const click = ++latest.current;
        setFailed(false);
        setVisibility({ ...visibility, isPublic });
        queue.current = queue.current.then(async () => {
            if (click !== latest.current) return;
            const answer = await saveVisibility(isPublic);
            if (answer) confirmed.current = answer;
            if (click !== latest.current) return;
            setVisibility(confirmed.current);
            setFailed(!answer);
            if (answer) onChange?.();
        });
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
            <Switch checked={visibility.isPublic} onChange={save} aria-label={LABEL} />
        </div>
    );
}
