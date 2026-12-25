import type { Metadata } from "next";
import ProfileClient from "./ProfileClient";

/**
 * The private stats dashboard — own account only. What others may see is
 * /player/[id], and only after opting in (components/VisibilityToggle.tsx).
 * noindex for the same reason as /settings.
 */
export const metadata: Metadata = {
    title: "Profile — Minesweeper Co-op",
    robots: { index: false, follow: false },
};

export default function ProfilePage() {
    return <ProfileClient />;
}
