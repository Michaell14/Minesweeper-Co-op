// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { activityRoom, shareOrigin } from './discord';

afterEach(() => vi.unstubAllGlobals());

test('one call is one room, and another call is another', () => {
    const id = 'i-1276580072400224306-gc-912952092627435520-912954213460484116';
    expect(activityRoom(id)).toBe(activityRoom(id));
    expect(activityRoom(id)).toMatch(/^DISCORD-[0-9A-Z]{6,11}$/);
    expect(activityRoom(`${id}1`)).not.toBe(activityRoom(id));
});

test('an ordinary visit shares its own origin', () => {
    expect(shareOrigin()).toBe(window.location.origin);
});

test('inside Discord the backend is reached through the mapped prefix', async () => {
    vi.resetModules();
    vi.stubGlobal('window', { location: new URL('https://123.discordsays.com/?instance_id=i-1&frame_id=f') });
    expect((await import('./serverUrl')).serverURL).toBe('https://123.discordsays.com/server');
    const discord = await import('./discord');
    expect(discord.shareOrigin()).toBe('https://www.minesweepercoop.com');
    expect(discord.activityRoom()).toBe(activityRoom('i-1'));

    // A second call in the same tab storage is a different session.
    const first = (await import('./session')).getOrCreateSessionId();
    expect((await import('./session')).getOrCreateSessionId()).toBe(first);
    vi.resetModules();
    vi.stubGlobal('window', { location: new URL('https://123.discordsays.com/?instance_id=i-2&frame_id=f') });
    expect((await import('./session')).getOrCreateSessionId()).not.toBe(first);
});
