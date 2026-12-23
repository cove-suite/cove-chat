import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Tooltip, TooltipProvider, TooltipTrigger } from '@cove-suite/ui';

const getUser = vi.fn();
vi.mock('@/api/client', () => ({ apiGetUser: (id: string) => getUser(id) }));

const auth = { user: { id: 'me', custom_msg: 'my bio' } };
vi.mock('@/store/store', () => ({
	useAuthStore: (sel: (s: typeof auth) => unknown) => sel(auth),
}));

import { UserBioLine, UserHoverContent } from './user-hover-content';

describe('UserBioLine', () => {
	beforeEach(() => {
		getUser.mockReset();
	});

	it('shows nothing for a user without a bio', async () => {
		getUser.mockResolvedValue({ custom_msg: '' });
		render(<UserBioLine userId="u1" />);
		await waitFor(() => expect(getUser).toHaveBeenCalledWith('u1'));
		expect(screen.queryByTestId('user-hover-bio')).toBeNull();
	});

	it('does not cache a failed request', async () => {
		getUser.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ custom_msg: 'back again' });
		const first = render(<UserBioLine userId="u5" />);
		await waitFor(() => expect(getUser).toHaveBeenCalledTimes(1));
		first.unmount();
		// Let the rejection reach the cache before hovering again.
		await new Promise((resolve) => setTimeout(resolve, 0));
		render(<UserBioLine userId="u5" />);
		await waitFor(() => expect(screen.getByTestId('user-hover-bio')).toHaveTextContent('back again'));
		expect(getUser).toHaveBeenCalledTimes(2);
	});

	it('does not reuse bios loaded for another account', async () => {
		getUser.mockResolvedValue({ custom_msg: 'their bio' });
		const first = render(<UserBioLine userId="u6" />);
		await waitFor(() => expect(screen.getByTestId('user-hover-bio')).toBeInTheDocument());
		first.unmount();
		auth.user = { id: 'someone-else', custom_msg: '' };
		render(<UserBioLine userId="u6" />);
		await waitFor(() => expect(getUser).toHaveBeenCalledTimes(2));
		auth.user = { id: 'me', custom_msg: 'my bio' };
	});

	it('shows the signed-in user bio from the auth store without fetching', () => {
		render(<UserBioLine userId="me" />);
		expect(screen.getByTestId('user-hover-bio')).toHaveTextContent('my bio');
		expect(getUser).not.toHaveBeenCalled();
	});

	it('lazily fetches another user bio once and shows nothing while it loads', async () => {
		getUser.mockResolvedValue({ custom_msg: 'their bio' });
		render(<UserBioLine userId="u2" />);
		expect(getUser).toHaveBeenCalledWith('u2');
		expect(screen.queryByTestId('user-hover-bio')).toBeNull();
		await waitFor(() => expect(screen.getByTestId('user-hover-bio')).toHaveTextContent('their bio'));
		// Re-rendering with the same user must not refetch (module cache).
		rerenderSameUser();
		expect(getUser).toHaveBeenCalledTimes(1);
	});

	function rerenderSameUser() {
		// The cache lives at module scope, so a second mount reuses the in-flight/settled entry.
		render(<UserBioLine userId="u2" />);
	}
});

describe('UserHoverContent', () => {
	beforeEach(() => {
		getUser.mockReset();
	});

	it('shows the username and the own bio when hovering the avatar', async () => {
		render(
			<TooltipProvider delayDuration={0}>
				<Tooltip>
					<TooltipTrigger asChild>
						<button type="button">avatar</button>
					</TooltipTrigger>
					<UserHoverContent userId="me" username="Casey" />
				</Tooltip>
			</TooltipProvider>,
		);
		fireEvent.pointerMove(screen.getByRole('button'));
		expect(await screen.findByText('Casey')).toBeInTheDocument();
		expect(screen.getByTestId('user-hover-bio')).toHaveTextContent('my bio');
		expect(getUser).not.toHaveBeenCalled();
	});

	it("fetches another user's bio", async () => {
		getUser.mockResolvedValue({ custom_msg: 'lazy bio' });
		render(
			<TooltipProvider delayDuration={0}>
				<Tooltip>
					<TooltipTrigger asChild>
						<button type="button">avatar</button>
					</TooltipTrigger>
					<UserHoverContent userId="u4" username="Robin" />
				</Tooltip>
			</TooltipProvider>,
		);
		fireEvent.pointerMove(screen.getByRole('button'));
		expect(await screen.findByText('Robin')).toBeInTheDocument();
		await waitFor(() => expect(screen.getByTestId('user-hover-bio')).toHaveTextContent('lazy bio'));
		expect(getUser).toHaveBeenCalledWith('u4');
	});
});