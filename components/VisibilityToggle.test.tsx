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
    expect(saveVisibility).toHaveBeenCalledWith(true);
    expect((await screen.findByRole('link', { name: 'See your public profile' })).getAttribute('href')).toBe('/player/abc');
});

test('a failed save goes back to private and says so', async () => {
    vi.mocked(saveVisibility).mockResolvedValue(null);
    render(<VisibilityToggle />);
    fireEvent.click(await toggle());
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByText(/only you can see them/)).toBeTruthy();
});
