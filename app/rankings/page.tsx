import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site";
import RankingsClient from "./RankingsClient";

const TITLE = "Minesweeper Rankings — Beginner, Intermediate and Expert";
const DESCRIPTION =
    "The fastest solo Minesweeper clears this week and all time, on classic no-guess boards, with replays. Plus the ranked 1v1 ladder.";

export const metadata: Metadata = {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: `${SITE_URL}/rankings` },
    openGraph: { type: "website", url: `${SITE_URL}/rankings`, title: TITLE, description: DESCRIPTION },
    twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export default function RankingsPage() {
    return <RankingsClient />;
}
