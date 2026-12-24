import React from 'react';
import { useMinesweeperStore } from '@/app/store';
import ScoreTable from '@/components/game/ScoreTable';
import { useGameStats } from '@/hooks/useGameStats';
import { elapsedSeconds, formatClock } from '@/lib/gameClock';
import BestTimeNote from '@/components/game/BestTimeNote';
import RunStatsPanel from '@/components/game/RunStatsPanel';
import AddFriendsFromGame from '@/components/game/AddFriendsFromGame';
import SupportLink from '@/components/SupportLink';

/** One number and its caption. */
function Stat({ label, value }: { label: string; value: string }) {
    return (
        <div className="text-center">
            <dt className="text-pixel-xs text-ink-muted">{label}</dt>
            <dd className="text-pixel-lg m-0">{value}</dd>
        </div>
    );
}

export interface GameSummaryProps {
    addRoomFriend: (playerId: string) => void;
    /**
     * Whether the viewer cleared their board. Passed by the dialog, which
     * already knows the outcome, rather than re-derived from state here.
     */
    won?: boolean;
    shareReplay?: () => void;
}

/**
 * What the run amounted to, derived from state the client already holds. Co-op
 * ends on the scoreboard; PVP is a race, where the only number that settles
 * anything is how far each player got.
 */
export default function GameSummary({ addRoomFriend, won = false, shareReplay }: GameSummaryProps) {
    const relaxed = useMinesweeperStore((state) => state.relaxed);
    const lives = useMinesweeperStore((state) => state.livesRemaining);
    const mode = useMinesweeperStore((state) => state.mode);
    const startedAt = useMinesweeperStore((state) => state.startedAt);
    const endedAt = useMinesweeperStore((state) => state.endedAt);
    const playerStatsInRoom = useMinesweeperStore((state) => state.playerStatsInRoom);
    const pvpOpponentName = useMinesweeperStore((state) => state.pvpOpponentName);
    const ratingUpdate = useMinesweeperStore((state) => state.ratingUpdate);

    const { ownProgress, safeCells, ownProgressPercent, opponentProgressPercent } = useGameStats();

    const duration =
        startedAt !== null && endedAt !== null ? formatClock(elapsedSeconds(startedAt, endedAt)) : null;

    const isPvp = mode === 'pvp';

    return (
        <div className="flex flex-col gap-4">
            {!isPvp && relaxed && <p className="text-pixel-xs text-center m-0">Standard co-op · {lives} / 3 lives remaining</p>}
            <dl className="flex flex-wrap justify-center gap-x-4 gap-y-2 sm:gap-x-8 m-0">
                {duration && <Stat label="Time" value={duration} />}
                {isPvp ? (
                    <>
                        <Stat label="You" value={`${ownProgressPercent}%`} />
                        <Stat label={pvpOpponentName || 'Opponent'} value={`${opponentProgressPercent}%`} />
                    </>
                ) : (
                    <>
                        <Stat label="Cleared" value={`${ownProgressPercent}%`} />
                        <Stat label="Cells" value={`${ownProgress}/${safeCells}`} />
                    </>
                )}
            </dl>

            {isPvp && ratingUpdate && (
                <p className="text-pixel-sm text-center m-0" role="status">
                    Rating {ratingUpdate.rating} ({ratingUpdate.change >= 0 ? '+' : ''}{ratingUpdate.change})
                </p>
            )}

            <BestTimeNote />

            {!isPvp && <RunStatsPanel shareReplay={shareReplay} />}

            {!isPvp && playerStatsInRoom.length > 0 && (
                <div className="overflow-x-auto">
                    <ScoreTable />
                </div>
            )}

            {/* Both modes: a quick match pairs strangers, the case this exists for. */}
            <AddFriendsFromGame addRoomFriend={addRoomFriend} />

            {/* Only after a clear: asking for a tip over a loss reads badly. */}
            {won && (
                <p className="text-center m-0">
                    <SupportLink className="text-pixel-xs text-ink-muted" iconSize={16} />
                </p>
            )}
        </div>
    );
}
