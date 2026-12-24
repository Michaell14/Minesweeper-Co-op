import { useSyncExternalStore } from 'react';
import { SITE_URL } from '@/lib/site';

/**
 * Running as a Discord Activity: Discord frames the site at
 * https://<client id>.discordsays.com and names the call in the query string.
 */
const HOST = /^(\d+)\.discordsays\.com$/;

/** Read once at load: navigating inside the frame drops the query. */
const launch = (() => {
    if (typeof window === 'undefined') return null;
    const { hostname, search } = window.location;
    const clientId = HOST.exec(hostname)?.[1] ?? null;
    // In development the query alone is enough, so the lobby can be opened without Discord.
    if (!clientId && process.env.NODE_ENV !== 'development') return null;
    const instanceId = new URLSearchParams(search).get('instance_id');
    return instanceId ? { clientId, instanceId } : null;
})();

const never = () => () => {};

export const inActivity = () => launch !== null;

/** False on the server and the first render, so hydration matches. */
export const useInDiscord = () => useSyncExternalStore(never, inActivity, () => false);

/** Where a link must point to work outside the frame. */
export const shareOrigin = () => (launch || typeof window === 'undefined' ? SITE_URL : window.location.origin);

/** One room per call: the same instance id gives everyone in it the same code. */
export const activityRoom = (instanceId = launch?.instanceId ?? ''): string => {
    // cyrb53: 53 bits, synchronous, plenty for telling calls apart.
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (let i = 0; i < instanceId.length; i++) {
        const code = instanceId.charCodeAt(i);
        a = Math.imul(a ^ code, 2654435761);
        b = Math.imul(b ^ code, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return `DISCORD-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36).toUpperCase()}`;
};

/** Discord holds its loading screen until the SDK shakes hands. */
export const readyDiscord = async () => {
    if (!launch?.clientId) return;
    const { DiscordSDK } = await import('@discord/embedded-app-sdk');
    await new DiscordSDK(launch.clientId).ready();
};
