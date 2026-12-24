import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import '@/i18n';
import '../strings/register';

const h = vi.hoisted(() => ({ mutate: vi.fn(async () => ({})), available: false }));
const setting = (key: string, value: unknown) => ({ key, value, owner_only: false });
vi.mock('@/domains/admin/api/use-admin', () => ({
	useAdminConfig: () => ({
		data: {
			passkeys_available: h.available,
			settings: [setting('security.passkeys', true), setting('security.require_protection', 'team'), setting('security.protection_days', 7)],
		},
	}),
	useAdminOverview: () => ({ data: undefined }),
	useUpdateAdminConfig: () => ({ mutateAsync: h.mutate, isPending: false }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import AdminSignInPanel from './admin-sign-in-panel';

const show = () =>
	render(
		<QueryClientProvider client={new QueryClient()}>
			<AdminSignInPanel />
		</QueryClientProvider>,
	);

describe('admin Sign-in rules', () => {
	it('explains why passkeys are not available and shows the saved rules', () => {
		show();
		expect(screen.getByRole('switch', { name: 'Passkeys' })).toBeDisabled();
		expect(screen.getByText('Needs a web address with HTTPS')).toBeInTheDocument();
		expect(screen.getByRole('combobox', { name: 'Require extra protection' })).toHaveTextContent('Admins and team');
		expect(screen.getByRole('combobox', { name: 'Time to set it up' })).toHaveTextContent('7 days');
	});

	it('saves the switch at once', async () => {
		h.available = true;
		show();
		fireEvent.click(screen.getByRole('switch', { name: 'Passkeys' }));
		await waitFor(() => expect(h.mutate).toHaveBeenCalledWith({ changes: { 'security.passkeys': false }, password: undefined }));
	});
});
