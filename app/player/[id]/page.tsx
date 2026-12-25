import type { Metadata } from "next";
import PlayerClient from "./PlayerClient";

/** Opting in to the rankings is not opting in to being found by name in a search engine. */
export const metadata: Metadata = {
    title: "Player — Minesweeper Co-op",
    robots: { index: false, follow: false },
};

export default function PlayerPage({ params }: { params: { id: string } }) {
    return <PlayerClient id={params.id} />;
}
