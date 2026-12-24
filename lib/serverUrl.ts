/**
 * Backend URL. NEXT_PUBLIC_SOCKET_URL overrides it, inlined at build time (a
 * change needs a Vercel rebuild).
 *
 * Its own module, deliberately free of imports: the REST clients
 * (`lib/*Api.ts`) run on every route through the layout, and reading this from
 * `lib/initSocket.ts` put the whole socket.io client on pages that never open
 * a socket. Only the game routes should pay for that.
 */

/** Discord's frame may only call itself; its `/server` URL mapping forwards to the backend. */
export const DISCORD_SERVER_PREFIX = "/server";

export const inDiscordFrame =
    typeof window !== "undefined" && window.location.hostname.endsWith(".discordsays.com");

export const serverURL = inDiscordFrame
    ? `${window.location.origin}${DISCORD_SERVER_PREFIX}`
    : process.env.NEXT_PUBLIC_SOCKET_URL ||
      (process.env.NODE_ENV === "development"
          ? "http://localhost:3001"
          : "https://nameless-coast-33840-33c3fd45fe2d.herokuapp.com"); // no trailing slash
