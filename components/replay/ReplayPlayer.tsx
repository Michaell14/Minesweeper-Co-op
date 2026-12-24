'use client'
import React from 'react';
import { Button, RadioCard, RadioCardGroup, Slider, Sprite } from '@/components/ds';
import styles from '@/components/game/board.module.css';
import { boardAt, nearbyMinesOf, type Replay, type ReplayCell } from '@/lib/replay';
import { efficiencyOf, formatRunTime, speedOf } from '@/lib/runStats';

const SPEEDS = ['1', '2', '4'] as const;

const CellView = React.memo(function CellView({ cell, nearby }: { cell: ReplayCell; nearby: number }) {
    const look = {
        closed: styles.closed,
        flagged: styles.flagged,
        mine: styles.mine,
        open: `${styles.open} ${nearby > 0 ? styles[`num${nearby}`] : ''}`,
    }[cell];
    return (
        <div className={`${styles.cell} ${look}`}>
            {cell === 'flagged' && <Sprite kind="flag" className={styles.cellSprite} />}
            {cell === 'mine' && <Sprite kind="mine" className={styles.cellSprite} />}
            {cell === 'open' && nearby > 0 ? nearby : ''}
        </div>
    );
});

export default function ReplayPlayer({ replay }: { replay: Replay }) {
    const [ms, setMs] = React.useState(0);
    const [playing, setPlaying] = React.useState(false);
    const [speed, setSpeed] = React.useState<string>('1');
    const { rows, cols, durationMs } = replay;

    React.useEffect(() => {
        if (!playing) return;
        let frame = 0;
        let last = performance.now();
        const tick = (now: number) => {
            const step = (now - last) * Number(speed);
            last = now;
            setMs((at) => Math.min(durationMs, at + step));
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [playing, speed, durationMs]);

    const ended = ms >= durationMs;
    React.useEffect(() => { if (ended) setPlaying(false); }, [ended]);

    const nearby = React.useMemo(() => nearbyMinesOf(replay), [replay]);
    const cells = React.useMemo(() => boardAt(replay, ms), [replay, ms]);

    const toggle = () => {
        if (ended) setMs(0);
        setPlaying(!playing);
    };

    return (
        <>
            <h1 className="text-pixel-xl">
                {replay.playerName} {replay.won ? 'cleared' : 'hit a mine on'} {cols}×{rows}
            </h1>
            <p className="text-pixel-xs text-ink-muted mt-2">
                {formatRunTime(durationMs)} · {replay.mines.length} mines · 3BV {replay.solvedThreeBV}/{replay.threeBV} ·{' '}
                {speedOf(replay)} 3BV/s · {efficiencyOf(replay)} efficiency
                {replay.players > 1 ? ` · ${replay.players} players` : ''}
            </p>

            <div className="max-w-xl mx-auto mt-4 flex flex-col gap-2">
                <div className="flex justify-center">
                    <Slider
                        aria-label="Position in the game"
                        min={0}
                        max={Math.ceil(durationMs)}
                        value={Math.round(ms)}
                        onChange={(value) => { setPlaying(false); setMs(value >= Math.ceil(durationMs) ? durationMs : value); }}
                    />
                </div>
                <div className="flex items-center justify-center gap-4">
                    <Button size="sm" intent="primary" onClick={toggle}>
                        {playing ? 'Pause' : ended ? 'Watch again' : 'Play'}
                    </Button>
                    <span className="text-pixel-sm">{formatRunTime(ms)} / {formatRunTime(durationMs)}</span>
                </div>
                <RadioCardGroup name="replaySpeed" value={speed} onChange={setSpeed} ariaLabel="Playback speed" wrap>
                    {SPEEDS.map((s) => <RadioCard key={s} value={s} label={`${s}x`} />)}
                </RadioCardGroup>
            </div>

            <div className="mt-6 overflow-x-auto [container-type:inline-size]">
                <div
                    role="img"
                    aria-label={`The board ${formatRunTime(ms)} into the game`}
                    data-cell-size="compact"
                    data-wide={cols > 16 || undefined}
                    className={`${styles.gameBoard} mx-auto`}
                    style={{ '--board-cols': cols, '--board-rows': rows, cursor: 'default' } as React.CSSProperties}>
                    {Array.from({ length: rows }, (_, r) => (
                        <div key={r} className={styles.gameRow}>
                            {cells.slice(r * cols, (r + 1) * cols).map((cell, c) => (
                                <CellView key={c} cell={cell} nearby={nearby[r * cols + c]} />
                            ))}
                        </div>
                    ))}
                </div>
            </div>
        </>
    );
}
