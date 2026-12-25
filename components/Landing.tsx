import React from 'react';
import { useMinesweeperStore } from '@/app/store';
import { useAccountProfile } from '@/hooks/useAccountProfile';
import { Button, ButtonLink, CalendarIcon, Dialog, DialogClose, SwordsIcon } from "@/components/ds";
import { DIALOGS, openDialog } from "@/lib/dialogs";
import AnnouncementBanner from '@/components/landing/AnnouncementBanner';
import JoinRoomForm from '@/components/landing/JoinRoomForm';
import CreateRoomForm from '@/components/landing/CreateRoomForm';
import NameDialog from '@/components/landing/NameDialog';
import MatchSearchingDialog from '@/components/landing/MatchSearchingDialog';
import QuickPlay, { type QuickPlayProps } from '@/components/landing/QuickPlay';
import RoomOptionsDialog from '@/components/landing/RoomOptionsDialog';
import CustomBoardDialog from '@/components/landing/CustomBoardDialog';
import CustomBoardErrorDialog from '@/components/landing/CustomBoardErrorDialog';

interface LandingParams {
    createRoom: () => void;
    joinRoom: () => void;
    findMatch: () => void;
    cancelMatch: () => void;
    startPracticeRace: () => void;
    startSolo: QuickPlayProps['startSolo'];
}

/**
 * The front page: one difficulty pick, a board to click, and a room to share.
 * Layout and composition only. `createRoom`/`joinRoom` go to the name dialogs, not the
 * forms: a form records the room code and opens a dialog, which emits once a
 * name is confirmed. Dialogs are mounted here but opened from anywhere.
 */
export default function Landing({ createRoom, joinRoom, findMatch, cancelMatch, startPracticeRace, startSolo }: LandingParams) {
    const setName = useMinesweeperStore((state) => state.setName);

    /*
     * A signed-in player never types a name: the server puts the account name
     * on the scoreboard whatever arrives (server/utils/playerIdentity.js).
     */
    const { profile, resolved } = useAccountProfile();
    const accountName = profile?.displayName?.trim() || null;

    /*
     * Seeded into the store: if the handshake's token did not resolve
     * server-side, this is the only name the emit carries. One-way, because
     * clearing on sign-out would wipe a GUEST's typed name.
     */
    React.useEffect(() => {
        if (accountName) setName(accountName);
    }, [accountName, setName]);

    /*
     * What both forms get, derived ONCE: the action if we know the player, null
     * for a guest, undefined while the account loads. `resolved` matters: acting
     * on a not-yet-loaded profile treats every signed-in player as a guest.
     */
    const named = resolved && accountName !== null;
    const skipNameDialog = (action: () => void): (() => void) | null | undefined =>
        resolved ? (named ? action : null) : undefined;

    /*
     * Quick Match is one click and reached before the account resolves, so the
     * click is HELD and replayed once the answer lands.
     */
    const [matchQueued, setMatchQueued] = React.useState(false);

    /** Only correct once `resolved`: before that, `named` means "not yet". */
    const startMatch = React.useCallback(() => {
        if (named) findMatch();
        else openDialog(DIALOGS.nameMatch);
    }, [named, findMatch]);

    // After the setName effect, so the store holds the account name when this fires.
    React.useEffect(() => {
        if (!matchQueued || !resolved) return;
        setMatchQueued(false);
        startMatch();
    }, [matchQueued, resolved, startMatch]);

    return (
        <>
            <AnnouncementBanner />

            {/* The nav already names the site; a second wordmark here cost the first screen a row. */}
            <h1 className="sr-only">Minesweeper Co-op</h1>

            <div className="mx-auto grid w-full max-w-md grid-cols-1 gap-4 px-4 py-4 lg:max-w-[1100px] lg:grid-cols-[1.45fr_1fr] lg:gap-10 lg:py-6">
                <QuickPlay startSolo={startSolo} />

                <div>
                    <h2 className="sr-only lg:not-sr-only lg:mb-4 lg:text-pixel-lg">Play together</h2>
                    <CreateRoomForm createRoom={skipNameDialog(createRoom)} retryCreateRoom={createRoom} />
                    <div className="mt-2 lg:mt-4">
                        <JoinRoomForm joinRoom={skipNameDialog(joinRoom)} />
                    </div>

                    <h2 className="sr-only lg:not-sr-only lg:mb-4 lg:mt-10 lg:text-pixel-lg">Or try</h2>
                    <div className="mt-4 grid grid-cols-2 gap-2 lg:mt-0 lg:grid-cols-1">
                        {/* A link, not a button: the daily is its own page, so it can
                            be crawled and opened in a new tab. */}
                        <ButtonLink
                            href="/daily"
                            size="sm"
                            aria-label="Today's puzzle — same board for everyone, ranked by time, one attempt">
                            <span className="flex h-full items-center gap-3 px-1 py-1 text-start">
                                <CalendarIcon size={16} className="shrink-0" />
                                Today&apos;s puzzle
                            </span>
                        </ButtonLink>
                        <Button
                            size="sm"
                            onClick={() => (resolved ? startMatch() : setMatchQueued(true))}
                            disabled={matchQueued}
                            aria-busy={matchQueued}
                            aria-label="Quick match — race a random opponent, no room code needed">
                            <span className="flex h-full items-center gap-3 px-1 py-1 text-start">
                                <SwordsIcon size={16} className="shrink-0" />
                                Quick match
                            </span>
                        </Button>
                    </div>
                </div>
            </div>

            <NameDialog
                id={DIALOGS.nameCreate}
                confirmLabel="Confirm and create room"
                onConfirm={createRoom}
                setName={setName}
            />
            <NameDialog
                id={DIALOGS.nameJoin}
                confirmLabel="Confirm and join room"
                onConfirm={joinRoom}
                setName={setName}
            />

            <NameDialog
                id={DIALOGS.nameMatch}
                confirmLabel="Confirm and find an opponent"
                onConfirm={findMatch}
                setName={setName}
            />
            <MatchSearchingDialog cancelMatch={cancelMatch} startPracticeRace={startPracticeRace} />

            <Dialog
                id={DIALOGS.matchError}
                title="Couldn't start a search."
                alert
                actions={<DialogClose aria-label="Close">Close</DialogClose>}>
                <p className="text-pixel-xs text-ink-muted">
                    Try again, or create a room and share the code instead.
                </p>
            </Dialog>

            <Dialog
                id={DIALOGS.soloError}
                title="Couldn't start your game."
                alert
                actions={<DialogClose aria-label="Close">Close</DialogClose>}>
                <p className="text-pixel-xs text-ink-muted">Click the board to try again.</p>
            </Dialog>

            <RoomOptionsDialog />
            <CustomBoardErrorDialog />
            <CustomBoardDialog />
        </>
    );
}
