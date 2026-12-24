import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import '../strings/register';
import { useAuthStore } from '@/store/store';
import type { AuthUser } from '@/types/api';

const h = vi.hoisted(() => ({ reset: vi.fn(), supported: true, loaded: true }));
vi.mock('../api/sign-in.api', () => ({ apiResetProtection: h.reset }));
vi.mock('../hooks/use-two-factor-supported', () => ({ useTwoFactorSupported: () => h.supported }));
vi.mock('@/domains/admin/api/use-admin', () => ({
	useAdminAccounts: () => ({
		data: h.loaded
			? {
					admins: [
						{ id: 'o', username: 'olga', role: 'owner' },
						{ id: 'a', username: 'adam', role: 'admin' },
						{ id: 'm', username: 'mona', role: 'moderator' },
					],
				}
			: undefined,
	}),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import ResetProtectionItem from './reset-protection-item';

const show = (viewer: string, userId: string) => {
	useAuthStore.setState({ user: { id: 'me', username: 'me', server_role: viewer } as AuthUser });
	return render(<ResetProtectionItem userId={userId} username="sam" />);
};
const item = () => screen.queryByRole('button', { name: 'Reset sign-in protection' });

describe('ResetProtectionItem', () => {
	beforeEach(() => {
		h.reset.mockReset().mockResolvedValue(undefined);
		h.supported = true;
		h.loaded = true;
	});

	it.each([
		['owner', 'a', true],
		['owner', 'x', true],
		['admin', 'x', true],
		['admin', 'm', true],
		['admin', 'a', false],
		['admin', 'o', false],
		['moderator', 'x', false],
	])('%s acting on %s: shown %s', (viewer, target, shown) => {
		show(viewer, target);
		expect(Boolean(item())).toBe(shown);
	});

	it('is hidden without the capability or before the roles are known', () => {
		h.supported = false;
		const first = show('owner', 'x');
		expect(item()).not.toBeInTheDocument();
		first.unmount();
		h.supported = true;
		h.loaded = false;
		show('admin', 'x');
		expect(item()).not.toBeInTheDocument();
	});

	it('asks for the admin password and resets', async () => {
		show('admin', 'x');
		fireEvent.click(item() as HTMLElement);
		const dialog = await screen.findByRole('dialog');
		expect(dialog).toHaveTextContent('Reset sign-in protection for sam?');
		fireEvent.change(within(dialog).getByLabelText(/Your password/), { target: { value: 'pw' } });
		fireEvent.click(within(dialog).getByRole('button', { name: 'Reset' }));
		await waitFor(() => expect(h.reset).toHaveBeenCalledWith('x', 'pw'));
	});
});
