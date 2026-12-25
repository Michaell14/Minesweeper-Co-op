// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import VisibilityToggle from './VisibilityToggle';
import { fetchVisibility, saveVisibility } from '@/lib/rankingsApi';

vi.mock('next-auth/react', () => ({ useSession: () => ({ status: 'authenticated' }) }));
vi.mock('@/lib/rankingsApi', () => ({ fetchVisibility: vi.fn(), saveVisibility: vi.fn() }));
beforeEach(() => vi.mocked(fetchVisibility).mockResolvedValue({ isPublic: false, publicId: null }));

const toggle = () => screen.findByRole('switch', { name: 'Show me in the rankings' });

test('is off until turned on, then links to what others see', async () => {
    vi.mocked(saveVisibility).mockResolvedValue({ isPublic: true, publicId: 'abc' });
    render(<VisibilityToggle />);
    expect((await toggle()).getAttribute('aria-checked') ?? String(((await toggle()) as HTMLInputElement).checked)).toBe('false');
    fireEvent.click(await toggle());
    await waitFor(() => expect(saveVisibility).toHaveBeenCalledWith(true));
    expect((await screen.findByRole('link', { name: 'See your public profile' })).getAttribute('href')).toBe('/player/abc');
});

test('a failed save goes back to private and says so', async () => {
    vi.mocked(saveVisibility).mockResolvedValue(null);
    render(<VisibilityToggle />);
    fireEvent.click(await toggle());
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByText(/only you can see them/)).toBeTruthy();
});

test('rapid changes are saved in order and the last one wins', async () => {
    const answers: ((v: { isPublic: boolean; publicId: string | null }) => void)[] = [];
    vi.mocked(saveVisibility).mockReset().mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
    render(<VisibilityToggle />);
    fireEvent.click(await toggle());
    await waitFor(() => expect(answers).toHaveLength(1));
    fireEvent.click(await toggle());

    // "Off" waits for "on" to land, and the late "on" does not flip the switch back.
    expect(saveVisibility).toHaveBeenCalledTimes(1);
    answers[0]({ isPublic: true, publicId: 'abc' });
    await waitFor(() => expect(saveVisibility).toHaveBeenLastCalledWith(false));
    expect(screen.getByText(/only you can see them/)).toBeTruthy();
    answers[1]({ isPublic: false, publicId: 'abc' });
    await waitFor(() => expect(saveVisibility).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/only you can see them/)).toBeTruthy();
});
