import type { Metadata } from "next";
import ReplayClient from "./ReplayClient";

/** One person's game, opened from a link they sent: nothing here for a search engine. */
export const metadata: Metadata = {
    title: "Replay — Minesweeper Co-op",
    robots: { index: false, follow: false },
};

export default function ReplayPage({ params }: { params: { id: string } }) {
    return <ReplayClient id={params.id} />;
}
