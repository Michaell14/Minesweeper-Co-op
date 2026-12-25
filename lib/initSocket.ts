import { io, Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@/shared/socketPayloads";
import { getBridgeToken } from "@/lib/authBridge";
// Not re-exported: anything reading the URL from here pulls socket.io with it.
import { DISCORD_SERVER_PREFIX, inDiscordFrame, serverURL } from "@/lib/serverUrl";

/**
 * The socket, carrying the protocol: emits and the `hooks/useGameEvents.ts`
 * handlers are checked against `shared/socketPayloads.ts`. Use this alias, not
 * a bare `Socket`, which accepts anything.
 */
export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Creates the client socket; connection is deferred to hooks/useSocketEvents.
 * The handshake carries `sessionId` (lib/session.ts) and `authToken`
 * (lib/authBridge.ts). `auth` is a function so BOTH are re-read on every
 * (re)connect; an object would present a long-expired token days later. A
 * missing token is sent as "" (anonymous); OAuth sign-in is a full-page
 * redirect, so the socket reconnects fresh with the new token.
 */
export function initSocket(sessionId?: string): AppSocket {
    // socket.io reads a URL path as a namespace, so the prefix goes in `path`. Discord proxies WebSockets, not long polling.
    const discord = inDiscordFrame && { path: `${DISCORD_SERVER_PREFIX}/socket.io`, transports: ["websocket"] };
    return io(discord ? window.location.origin : serverURL, {
        ...discord,
        reconnection: true,
        autoConnect: false,
        auth: (cb) => {
            getBridgeToken()
                .then((token) => cb({ sessionId: sessionId || "", authToken: token || "" }))
                .catch(() => cb({ sessionId: sessionId || "", authToken: "" }));
        },
    });
}
