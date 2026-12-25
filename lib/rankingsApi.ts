/** Public reads (rankings, ladder, replays, opted-in profiles) and the opt-in. Null means "not available". */

import { serverURL } from "@/lib/serverUrl";
import { getBridgeToken } from "@/lib/authBridge";
import type { Replay } from "@/lib/replay";

export interface RankingEntry {
    name: string;
    avatar: string;
    publicId: string;
    durationMs: number;
    threeBV: number;
    clicks: number;
    replayId: string | null;
}

export interface LadderEntry {
    name: string;
    avatar: string;
    publicId: string;
    rating: number;
    games: number;
    wins: number;
}

export interface PublicPlayer {
    name: string;
    avatar: string;
    bests: { board: string; durationMs: number; threeBV: number; clicks: number; replayId: string | null }[];
    rating: { rating: number; games: number; wins: number } | null;
    stats: {
        coopGames: number; coopWins: number;
        pvpGames: number; pvpWins: number;
        dailyGames: number; dailyWins: number;
    };
    achievements: string[];
}

export interface Visibility {
    isPublic: boolean;
    publicId: string | null;
}

/** 'missing' is an answer (a dead link); null is no answer. */
const read = async <T>(path: string, field: string): Promise<T | 'missing' | null> => {
    try {
        const res = await fetch(`${serverURL}${path}`);
        if (res.status === 404) return 'missing';
        if (!res.ok) return null;
        return ((await res.json()) as Record<string, T>)[field] ?? null;
    } catch {
        return null;
    }
};

const listOrNull = async <T>(path: string) => {
    const entries = await read<T[]>(path, 'entries');
    return entries === 'missing' ? null : entries;
};

export const fetchRanking = (board: string, window: 'week' | 'all') =>
    listOrNull<RankingEntry>(`/api/rankings/${board}?window=${window}`);

export const fetchLadder = () => listOrNull<LadderEntry>('/api/ladder');

export const fetchReplay = (id: string) => read<Replay>(`/api/replays/${encodeURIComponent(id)}`, 'replay');

export const fetchPlayer = (id: string) => read<PublicPlayer>(`/api/players/${encodeURIComponent(id)}`, 'player');

const visibility = async (method: 'GET' | 'PUT', isPublic?: boolean): Promise<Visibility | null> => {
    const token = await getBridgeToken();
    if (!token) return null;
    try {
        const res = await fetch(`${serverURL}/api/me/visibility`, {
            method,
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            ...(method === 'PUT' && { body: JSON.stringify({ isPublic }) }),
        });
        return res.ok ? ((await res.json()) as Visibility) : null;
    } catch {
        return null;
    }
};

export const fetchVisibility = () => visibility('GET');
export const saveVisibility = (isPublic: boolean) => visibility('PUT', isPublic);
