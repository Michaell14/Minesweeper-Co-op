'use client'
import React from 'react';
import { Button, Field, Input } from '@/components/ds';

/** Copies a link, or shows it to be copied by hand where the clipboard is refused. */
export default function CopyLinkButton({ url, label }: { url: string; label: string }) {
    const [state, setState] = React.useState<'idle' | 'copied' | 'manual'>('idle');

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(url);
            setState('copied');
        } catch {
            setState('manual');
        }
    };

    return (
        <div>
            <Button size="sm" onClick={() => void copy()}>{state === 'copied' ? 'Copied!' : label}</Button>
            {state === 'manual' && (
                <Field label="Copy this link" className="mt-3">
                    <Input readOnly value={url} onFocus={(event) => event.target.select()} />
                </Field>
            )}
        </div>
    );
}
