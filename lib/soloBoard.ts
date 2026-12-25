import { CLASSIC_BOARDS, DEFAULT_CLASSIC_BOARD } from '@/shared/boardConfig';

/** The classic board last picked on the front page. Per browser; a convenience, not a setting. */
const KEY = 'minesweeper_solo_board';

export function readSoloBoard(): string {
    try {
        const stored = localStorage.getItem(KEY);
        if (CLASSIC_BOARDS.some((b) => b.id === stored)) return stored as string;
    } catch { /* storage blocked: the default is fine */ }
    return DEFAULT_CLASSIC_BOARD.id;
}

export function saveSoloBoard(id: string): void {
    try {
        localStorage.setItem(KEY, id);
    } catch { /* as above */ }
}
